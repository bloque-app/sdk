import { BaseClient, BloqueConfigError } from '@bloque/sdk-core';
import type {
  AuthorizeC2pParams,
  AuthorizeC2pResult,
  C2pAuthorization,
} from './types';

const QUOTE_ID = /^[A-Za-z0-9_.:-]{1,128}$/;
const METHOD = /^[a-z0-9_]{1,32}$/;
/** Each field and the format the collection enforces. */
const FIELDS: Readonly<Record<keyof C2pAuthorization, RegExp>> = {
  authKey: /^[A-Za-z0-9]{6,8}$/,
  documentId: /^[VEJPG][0-9]{5,9}$/,
  bankId: /^[0-9]{3,4}$/,
  phone: /^[0-9]{10,11}$/,
};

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
   * the payer's own session. Bloque seals it for at most five minutes and
   * returns a one-time handle; the order for `quoteId` must be filed with
   * that handle before `expiresAt`. A handle that expired needs a new C2P
   * key from the payer's bank: never resend an old one.
   *
   * Each field is checked against the format the collection enforces
   * before anything is sent, so a bad value never leaves the device. Error
   * messages name the field, never its value.
   *
   * @throws {BloqueConfigError} If an argument is invalid or there is no session
   *
   * @example
   * ```typescript
   * const { handle, expiresAt } = await bloque.swap.c2p.authorize({
   *   quoteId,
   *   authorization: { authKey, documentId, bankId, phone },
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
    const method = (params?.method ?? 'c2p').trim();
    if (!METHOD.test(method)) {
      throw new BloqueConfigError('method is malformed');
    }
    const authorization = {} as C2pAuthorization;
    for (const field of Object.keys(FIELDS) as (keyof C2pAuthorization)[]) {
      const value = params?.authorization?.[field];
      if (typeof value !== 'string' || !FIELDS[field].test(value.trim())) {
        throw new BloqueConfigError(
          `authorization.${field} is missing or malformed`,
        );
      }
      authorization[field] = value.trim();
    }

    const response = await this.httpClient.request<AuthorizationResponse>({
      method: 'POST',
      path: '/api/swap/payin/authorizations',
      body: { quote_id: quoteId, method, authorization },
    });
    return {
      handle: response.handle,
      quoteId: response.quote_id,
      expiresAt: response.expires_at,
    };
  }
}
