/**
 * The payer's C2P authorization for one VES pay-in: what their bank's C2P
 * collection needs, and nothing else. Swaps never keeps it: it is sealed
 * for at most two minutes and used once.
 */
export interface C2pAuthorization {
  /** The C2P key (one-time code) the payer's bank gave them. */
  authKey: string;
  /** The payer's identity document number, e.g. `V12345678`. */
  documentId: string;
  /** The payer's bank code. */
  bankId: string;
  /** The phone number the payer registered for C2P with their bank. */
  phone: string;
  /** The collection method, e.g. `c2p`. */
  method: string;
}

export interface AuthorizeC2pParams {
  /** The quote this pay-in executes; the order is filed against it. */
  quoteId: string;
  authorization: C2pAuthorization;
}

export interface AuthorizeC2pResult {
  /** A one-time handle for the sealed authorization; hand it to the order. */
  handle: string;
  quoteId: string;
  /** When the handle stops working: file the order before this. */
  expiresAt: string;
}
