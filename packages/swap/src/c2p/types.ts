/**
 * The payer's C2P authorization for one VES pay-in: exactly what their
 * bank's C2P collection needs. Bloque never keeps it: it is sealed for at
 * most five minutes and used once.
 */
export interface C2pAuthorization {
  /** The C2P key (one-time code) the payer's bank gave them: 6 to 8 letters or digits. */
  authKey: string;
  /** The payer's identity document: V, E, J, P or G, then 5 to 9 digits, e.g. `V12345678`. */
  documentId: string;
  /** The payer's bank code: 3 or 4 digits. */
  bankId: string;
  /** The phone number the payer registered for C2P with their bank: 10 or 11 digits. */
  phone: string;
}

export interface AuthorizeC2pParams {
  /** The quote this pay-in executes; the order is filed against it. */
  quoteId: string;
  /** The collection method; `c2p` unless told otherwise. */
  method?: string;
  authorization: C2pAuthorization;
}

export interface AuthorizeC2pResult {
  /** A one-time handle for the sealed authorization; hand it to the order. */
  handle: string;
  quoteId: string;
  /** When the handle stops working: file the order before this. */
  expiresAt: string;
}
