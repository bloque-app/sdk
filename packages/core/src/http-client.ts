import { API_BASE_URLS, DEFAULT_HEADERS } from './constants';
import {
  type BloqueAPIError,
  BloqueAuthenticationError,
  BloqueConfigError,
  BloqueNetworkError,
  BloqueRateLimitError,
  BloqueTimeoutError,
  createBloqueError,
} from './errors';
import { warnMissingKey } from './keys';
import { type ErrorNext, nextFor } from './next';
import type {
  BloqueInternalConfig,
  BloqueSDKConfig,
  RequestOptions,
} from './types';

const EXCHANGE_REFRESH_BUFFER_MS = 60_000;
const IDEMPOTENCY_HEADER = 'Idempotency-Key';
const IDEMPOTENT_METHODS = new Set(['POST', 'PUT']);

const isFrontendPlatform = (platform?: string) =>
  platform === 'browser' || platform === 'react-native';

export class HttpClient {
  /**
   * Internal configuration with runtime state.
   * @internal - Do not access directly. Use public getters instead.
   * This field is private to prevent external access and mutations.
   */
  private readonly _config: BloqueInternalConfig;
  private readonly baseUrl: string;

  private _exchangeExpiry = 0;
  private _exchangePromise: Promise<void> | null = null;

  private readonly publicRoutes = [
    '/api/aliases',
    '/api/origins/*/assert',
    '/api/origins/*/connect',
    '/api/origins/*/metadata',
    '/api/origins',
    '/api/api-keys/exchange',
  ];

  constructor(config: BloqueSDKConfig) {
    // Clone config to prevent external mutations
    const internalConfig: BloqueInternalConfig = { ...config };
    this.validateConfig(internalConfig);
    this._config = internalConfig;
    this.baseUrl =
      internalConfig.baseUrl ??
      API_BASE_URLS[internalConfig.mode ?? 'production'];
  }

  /**
   * Get the origin identifier.
   * @public
   */
  get origin(): string | undefined {
    return this._config.origin;
  }

  /**
   * Get the authentication strategy.
   * @public
   */
  get auth() {
    return this._config.auth;
  }

  /**
   * Get the URN of the currently connected identity.
   * @public
   * @returns The URN if a session is active, undefined otherwise.
   */
  get urn(): string | undefined {
    return this._config.urn;
  }

  /**
   * Get the current access token (if any).
   * @internal
   */
  get accessToken(): string | undefined {
    return this._config.accessToken;
  }

  /**
   * Set the access token for authenticated requests.
   * @internal - Called internally after successful authentication.
   */
  setAccessToken(token: string): void {
    this._config.accessToken = token;
  }

  /**
   * Persist JWT token in configured token storage, when provided.
   * @internal - Optional for cookie-based JWT sessions.
   */
  setJwtToken(token: string): void {
    if (this._config.auth.type !== 'jwt') {
      throw new BloqueConfigError('JWT token can only be set for JWT auth');
    }

    this._config.tokenStorage?.set(token);
    this._config.accessToken = token;
  }

  /**
   * Get JWT token from configured token storage, when provided.
   * @internal - Optional helper for sessions that persist tokens client-side.
   */
  getJwtToken(): string | null {
    if (this._config.auth.type !== 'jwt') {
      throw new BloqueConfigError('JWT token is only available for JWT auth');
    }

    return this._config.tokenStorage?.get() ?? null;
  }

  /**
   * Set the URN of the connected identity.
   * @internal - Called internally when connecting to a user session.
   */
  setUrn(urn: string): void {
    this._config.urn = urn;
  }

  /**
   * Set the origin identifier for the current session.
   * @internal - Called internally when origin is resolved after JWT authentication.
   */
  setOrigin(origin: string): void {
    this._config.origin = origin;
  }

  /**
   * Create an isolated copy with its own session state (accessToken, urn, origin).
   * Used to encapsulate per-identity sessions without mutating the root client.
   */
  fork(): HttpClient {
    return new HttpClient({ ...this._config } as BloqueSDKConfig);
  }

  private validateConfig(config: BloqueInternalConfig): void {
    config.mode ??= 'production';
    config.platform ??= 'node';
    config.timeout ??= 30000; // 30 seconds default

    // Set default retry configuration
    config.retry ??= {};
    config.retry.enabled ??= true;
    config.retry.maxRetries ??= 3;
    config.retry.initialDelay ??= 1000; // 1 second
    config.retry.maxDelay ??= 30000; // 30 seconds

    if (!['sandbox', 'production'].includes(config.mode)) {
      throw new BloqueConfigError(
        'Mode must be either "sandbox" or "production"',
      );
    }

    if (config.timeout !== undefined && config.timeout < 0) {
      throw new BloqueConfigError('Timeout must be a non-negative number');
    }

    if (config.retry.maxRetries !== undefined && config.retry.maxRetries < 0) {
      throw new BloqueConfigError('maxRetries must be a non-negative number');
    }

    if (
      config.retry.initialDelay !== undefined &&
      config.retry.initialDelay < 0
    ) {
      throw new BloqueConfigError('initialDelay must be a non-negative number');
    }

    if (config.retry.maxDelay !== undefined && config.retry.maxDelay < 0) {
      throw new BloqueConfigError('maxDelay must be a non-negative number');
    }

    if (config.auth.type === 'apiKey') {
      if (!config.auth.apiKey?.trim()) {
        throw new BloqueConfigError(
          'API key (sk_ secret key) is required for apiKey authentication',
        );
      }

      if (isFrontendPlatform(config.platform)) {
        throw new BloqueConfigError(
          'API key authentication is not allowed in frontend platforms',
        );
      }
    }

    if (config.auth.type === 'originKey') {
      if (!config.auth.originKey?.trim()) {
        throw new BloqueConfigError(
          'Origin key is required for originKey authentication',
        );
      }

      if (!config.origin?.trim()) {
        throw new BloqueConfigError(
          'Origin is required for originKey authentication',
        );
      }

      if (isFrontendPlatform(config.platform)) {
        throw new BloqueConfigError(
          'Origin key authentication is not allowed in frontend platforms',
        );
      }
    }

    if (config.auth.type === 'jwt') {
      if (config.platform !== 'browser' && !config.tokenStorage) {
        throw new BloqueConfigError(
          'tokenStorage must be provided when using JWT authentication outside browser platform',
        );
      }
    }
  }

  private isPublicRoute(path: string): boolean {
    const pathWithoutQuery = path.split('?')[0];
    return this.publicRoutes.some((route) => {
      const pattern = route.replace(/\*/g, '[^/]+');
      const regex = new RegExp(`^${pattern}$`);
      return regex.test(pathWithoutQuery);
    });
  }

  private buildAuthHeaders(path: string): Record<string, string> {
    if (this.isPublicRoute(path)) {
      return {};
    }

    if (this._config.auth.type === 'apiKey') {
      if (this._config.accessToken) {
        return { Authorization: `Bearer ${this._config.accessToken}` };
      }
      return {};
    }

    if (this._config.auth.type === 'originKey') {
      if (this._config.accessToken) {
        return { Authorization: `Bearer ${this._config.accessToken}` };
      }
      return { Authorization: this._config.auth.originKey };
    }

    if (this._config.auth.type === 'jwt') {
      if (this._config.platform === 'browser') {
        return {};
      }

      const token = this._config.tokenStorage?.get();
      if (!token) {
        throw new BloqueConfigError('Authentication token is missing');
      }

      return { Authorization: `Bearer ${token}` };
    }

    return {};
  }

  /**
   * Determines if an error is retryable.
   */
  private isRetryableError(error: unknown): boolean {
    // Retry on rate limit, service unavailable, network errors, and timeouts
    if (
      error instanceof BloqueRateLimitError ||
      error instanceof BloqueNetworkError ||
      error instanceof BloqueTimeoutError
    ) {
      return true;
    }

    // Retry on 503 Service Unavailable, unless the API says retrying won't help
    if (error instanceof Error && 'status' in error && error.status === 503) {
      const response = (error as { response?: unknown }).response as
        | { extra_details?: { retryable?: unknown } }
        | undefined;
      return response?.extra_details?.retryable !== false;
    }

    return false;
  }

  /**
   * Calculates the delay before the next retry attempt.
   * Respects the Retry-After header if present, otherwise uses exponential backoff.
   */
  private calculateRetryDelay(
    attempt: number,
    retryAfterHeader?: string,
  ): number {
    const { initialDelay = 1000, maxDelay = 30000 } = this._config.retry ?? {};

    // Respect Retry-After header if present
    if (retryAfterHeader) {
      const retryAfterSeconds = Number.parseInt(retryAfterHeader, 10);
      if (!Number.isNaN(retryAfterSeconds)) {
        return Math.min(retryAfterSeconds * 1000, maxDelay);
      }

      // Retry-After might be an HTTP date
      const retryAfterDate = new Date(retryAfterHeader);
      if (!Number.isNaN(retryAfterDate.getTime())) {
        const delay = retryAfterDate.getTime() - Date.now();
        return Math.min(Math.max(delay, 0), maxDelay);
      }
    }

    // Exponential backoff: initialDelay * (2 ^ attempt)
    const exponentialDelay = initialDelay * 2 ** attempt;

    // Add jitter (±25%) to prevent thundering herd
    const jitter = exponentialDelay * 0.25 * (Math.random() * 2 - 1);

    return Math.min(exponentialDelay + jitter, maxDelay);
  }

  /**
   * Sleeps for the specified duration in milliseconds.
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private generateIdempotencyKey(): string {
    if (
      typeof globalThis.crypto !== 'undefined' &&
      typeof globalThis.crypto.randomUUID === 'function'
    ) {
      return globalThis.crypto.randomUUID();
    }

    return `idem_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  }

  /** The error code, in any of the shapes the API answers with. */
  private errorCode(data: unknown): string | undefined {
    const body = data as {
      code?: unknown;
      error?: unknown;
      extra?: { code?: unknown };
    } | null;
    return [body?.code, body?.extra?.code, body?.error].find(
      (value): value is string => typeof value === 'string' && value !== '',
    );
  }

  private isIdempotencyKeyError(
    status: number,
    errorData: { message?: string; code?: string },
  ): boolean {
    if (status !== 409 && status !== 400) {
      return false;
    }

    const haystack = `${errorData.code ?? ''} ${errorData.message ?? ''}`
      .toLowerCase()
      .trim();

    return (
      haystack.includes('idempotency-key') ||
      haystack.includes('idempotency key') ||
      haystack.includes('duplicated idempotency key')
    );
  }

  /**
   * Ensures the SDK has a valid JWT from exchanging the sk_ secret key.
   * Uses promise coalescing to prevent concurrent exchange calls.
   * @internal
   */
  async ensureExchanged(): Promise<void> {
    if (this._config.auth.type !== 'apiKey') return;

    if (this._exchangePromise) {
      await this._exchangePromise;
      return;
    }

    if (
      this._config.accessToken &&
      Date.now() < this._exchangeExpiry - EXCHANGE_REFRESH_BUFFER_MS
    ) {
      return;
    }

    this._exchangePromise = (async () => {
      try {
        const auth = this._config.auth as {
          type: 'apiKey';
          apiKey: string;
          scopes?: string[];
        };
        // Nothing of the caller's has been sent yet, so this is a read.
        const response = await this.request<{
          access_token: string;
          expires_in: number;
          token_type: string;
        }>({
          method: 'POST',
          path: '/api/api-keys/exchange',
          body: { key: auth.apiKey, scopes: auth.scopes },
          _skipExchange: true,
          _reading: true,
        });

        if (!response.access_token) {
          throw new BloqueAuthenticationError(
            'API key exchange returned an invalid response (missing access_token)',
            { status: 401, next: 'fix' },
          );
        }

        this._config.accessToken = response.access_token;
        this._exchangeExpiry = Date.now() + response.expires_in * 1000;
      } finally {
        this._exchangePromise = null;
      }
    })();

    await this._exchangePromise;
  }

  async request<T, U = unknown>(options: RequestOptions<U>): Promise<T> {
    if (this._config.auth.type === 'apiKey' && !options._skipExchange) {
      await this.ensureExchanged();
    }

    const {
      method,
      path,
      body,
      headers = {},
      timeout,
      authorizationOverride,
    } = options;
    const url = `${this.baseUrl}${path}`;

    const requestHeaders: Record<string, string> = {
      ...DEFAULT_HEADERS,
      ...(authorizationOverride
        ? { Authorization: authorizationOverride }
        : this.buildAuthHeaders(path)),
      ...headers,
    };
    if (IDEMPOTENT_METHODS.has(method.toUpperCase())) {
      requestHeaders[IDEMPOTENCY_HEADER] =
        requestHeaders[IDEMPOTENCY_HEADER] || this.generateIdempotencyKey();
    }

    // Determine the timeout to use (per-request timeout or default config timeout)
    const effectiveTimeout =
      timeout !== undefined ? timeout : (this._config.timeout ?? 30000);

    const { enabled: retryEnabled = true, maxRetries = 3 } =
      this._config.retry ?? {};

    const verb = method.toUpperCase();
    const context = {
      path,
      reading: options._reading || verb === 'GET' || verb === 'HEAD',
      callerKey:
        !options._automaticKey &&
        Object.entries(headers).some(
          ([name, value]) =>
            name.toLowerCase() === 'idempotency-key' && value !== '',
        ),
    };
    if (
      options._movesMoney &&
      !context.callerKey &&
      this._config.warnOnMissingKey !== false
    ) {
      warnMissingKey();
    }
    // An earlier attempt may have been carried out: its answer was lost.
    let unanswered = false;
    const settle = (error: BloqueAPIError, next: ErrorNext) => {
      const doubtful =
        unanswered &&
        !context.reading &&
        (next === 'fix' || next === 'approve');
      Object.assign(error, { next: doubtful ? 'look' : next });
    };

    let lastError: Error | undefined;
    let attempt = 0;

    // Retry loop
    while (attempt <= (retryEnabled ? maxRetries : 0)) {
      // Create AbortController for timeout handling
      const controller = new AbortController();
      let timeoutId: ReturnType<typeof setTimeout> | undefined;

      // Set up timeout only if effectiveTimeout > 0
      if (effectiveTimeout > 0) {
        timeoutId = setTimeout(() => {
          controller.abort();
        }, effectiveTimeout);
      }

      try {
        const response = await fetch(url, {
          method,
          headers: requestHeaders,
          body: body ? JSON.stringify(body) : undefined,
          credentials:
            this._config.auth.type === 'jwt' &&
            this._config.platform === 'browser'
              ? 'include'
              : undefined,
          signal: controller.signal,
        });

        // Clear timeout on successful response
        if (timeoutId !== undefined) {
          clearTimeout(timeoutId);
        }

        const text = await response.text().catch(() => undefined);
        let responseData: unknown = {};
        let readable = text !== undefined;
        if (text) {
          try {
            responseData = JSON.parse(text);
          } catch {
            readable = false;
          }
        }

        if (!response.ok) {
          const errorData = responseData as {
            message?: string;
            code?: string;
          };

          // Extract metadata for error
          const requestId =
            response.headers.get('X-Request-ID') ??
            response.headers.get('Request-ID') ??
            undefined;

          const retryAfterHeader = response.headers.get('Retry-After');

          // Create appropriate error type. Routed through createBloqueError
          // uniformly (including 429s) so error codes like
          // E_TIER_LIMIT_EXCEEDED are mapped to their specific class instead
          // of always falling back to the generic BloqueRateLimitError.
          const apiError = createBloqueError(
            errorData.message ||
              (response.status === 429
                ? 'Rate limit exceeded'
                : `HTTP ${response.status}: ${response.statusText}`),
            {
              status: response.status,
              code: this.errorCode(responseData),
              requestId,
              response: responseData,
              retryAfter: retryAfterHeader
                ? Number.parseInt(retryAfterHeader, 10)
                : undefined,
              httpClient: this,
            },
          );

          settle(
            apiError,
            nextFor({
              ...context,
              status: response.status,
              code: apiError.code,
              message: errorData.message,
            }),
          );

          if (this.isIdempotencyKeyError(response.status, errorData)) {
            throw apiError;
          }

          // Check if this error is retryable
          if (
            retryEnabled &&
            attempt < maxRetries &&
            this.isRetryableError(apiError)
          ) {
            lastError = apiError;
            const delay = this.calculateRetryDelay(
              attempt,
              retryAfterHeader ?? undefined,
            );
            await this.sleep(delay);
            unanswered ||= response.status !== 429;
            attempt++;
            continue;
          }

          throw apiError;
        }

        if (!readable) {
          const unread = createBloqueError('The answer could not be read', {
            status: response.status,
            code: 'E_UNREADABLE_ANSWER',
          });
          settle(unread, nextFor({ ...context, status: response.status }));
          throw unread;
        }

        // Success!
        return responseData as T;
      } catch (error) {
        // Clear timeout on error
        if (timeoutId !== undefined) {
          clearTimeout(timeoutId);
        }

        // Re-throw if it's already a BloqueAPIError (from the !response.ok block
        // above): its retry was already decided there, so it keeps its type
        if (
          error &&
          typeof error === 'object' &&
          'name' in error &&
          typeof error.name === 'string' &&
          error.name.startsWith('Bloque')
        ) {
          throw error;
        }

        let processedError: BloqueAPIError;

        // Handle AbortError (timeout)
        if (error instanceof Error && error.name === 'AbortError') {
          processedError = new BloqueTimeoutError(
            `Request timeout after ${effectiveTimeout}ms`,
            {
              timeoutMs: effectiveTimeout,
              cause: error,
            },
          );
        } else if (error instanceof Error) {
          processedError = new BloqueNetworkError(
            `Request failed: ${error.message}`,
            {
              cause: error,
            },
          );
        } else {
          processedError = createBloqueError('Unknown error occurred', {
            code: 'UNKNOWN_ERROR',
          });
        }

        settle(processedError, nextFor(context));

        // Check if we should retry
        if (
          retryEnabled &&
          attempt < maxRetries &&
          this.isRetryableError(processedError)
        ) {
          lastError = processedError;
          const delay = this.calculateRetryDelay(attempt);
          await this.sleep(delay);
          unanswered = true;
          attempt++;
          continue;
        }

        throw processedError;
      }
    }

    // If we've exhausted all retries, throw the last error
    throw (
      lastError ||
      createBloqueError('Request failed after retries', {
        code: 'MAX_RETRIES_EXCEEDED',
      })
    );
  }
}
