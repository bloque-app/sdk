import { BaseClient, BloqueConfigError } from '@bloque/sdk-core';
import type {
  AuthorizeC2pParams,
  AuthorizeC2pResult,
  C2pAuthorization,
} from './types';

const QUOTE_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const VALUE = /^[\x21-\x7e]{1,64}$/;
const FIELDS = [
  'authKey',
  'documentId',
  'bankId',
  'phone',
  'method',
] as const satisfies readonly (keyof C2pAuthorization)[];

interface AuthorizationResponse {
  handle: string;
  quote_id: string;
  expires_at: string;
}

/**
 * C2P client: the payer's authorization for a VES pay-in collected by C2P.
 */
export class C2pClient extends BaseClient {
  /**
   * Hand over the payer's C2P authorization for a quoted VES pay-in, with
   * the payer's own session. Bloque seals it for at most two minutes and
   * returns a one-time handle; the order for `quoteId` must be filed with
   * that handle before `expiresAt`. A handle that expired needs a new C2P
   * key from the payer's bank: never resend an old one.
   *
   * Error messages from this method never contain the authorization's
   * values.
   *
   * @throws {BloqueConfigError} If an argument is invalid or there is no session
   *
   * @example
   * ```typescript
   * const { handle, expiresAt } = await bloque.swap.c2p.authorize({
   *   quoteId,
   *   authorization: { authKey, documentId, bankId, phone, method: 'c2p' },
   * });
   * ```
   */
  async authorize(params: AuthorizeC2pParams): Promise<AuthorizeC2pResult> {
    if (!this.httpClient.urn) {
      throw new BloqueConfigError(
        'User URN is not available. Please connect to a session first.',
      );
    }
    const quoteId = params?.quoteId?.trim();
    if (!quoteId || !QUOTE_ID.test(quoteId)) {
      throw new BloqueConfigError('quoteId is missing or malformed');
    }
    const authorization = {} as C2pAuthorization;
    for (const field of FIELDS) {
      const value = params?.authorization?.[field];
      if (typeof value !== 'string' || !VALUE.test(value.trim())) {
        throw new BloqueConfigError(
          `authorization.${field} is missing or malformed`,
        );
      }
      authorization[field] = value.trim();
    }

    const response = await this.httpClient.request<AuthorizationResponse>({
      method: 'POST',
      path: '/api/swap/payin/authorizations',
      body: { quote_id: quoteId, authorization },
    });
    return {
      handle: response.handle,
      quoteId: response.quote_id,
      expiresAt: response.expires_at,
    };
  }
}
