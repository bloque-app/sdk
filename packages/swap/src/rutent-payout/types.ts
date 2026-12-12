/**
 * The person a Bloque→Venezuela payout pays (a mobile bank payment). It is
 * personal data: the SDK sends it only in the request body, never in a URL,
 * and names a field, never its value, when it refuses one.
 */
export interface RutentPayoutBeneficiary {
  /** First and last name: printable text, 1 to 255 characters. */
  name: string;
  /** V (Venezuelan) or E (foreign resident): people only. */
  idType: 'V' | 'E';
  /** 5 to 9 digits, no dots or dashes. */
  idNumber: string;
  /** The Venezuelan bank's 4-digit code. */
  bankCode: string;
  /** 11 digits, 04XXXXXXXXX. */
  phone: string;
}

/** Parameters for {@link RutentPayoutClient.createPayout}. */
export interface CreateRutentPayoutParams {
  /**
   * rutent's payout reference for this payout: a lowercase UUIDv4 the order
   * filer minted. The rutent order is filed afterwards with it.
   */
  payoutRef: string;
  /** Your own account to pay from (it must hold the bUSDC). */
  accountUrn: string;
  /** bUSDC in 6-decimal minor units, a positive integer string. */
  amount: string;
  /**
   * This environment's rutent reserve: `0x` plus 64 hex characters. Bloque
   * accepts only that reserve.
   */
  destination: string;
  /** The person paid. Your passkey approval covers it (by digest). */
  beneficiary: RutentPayoutBeneficiary;
}

/** A created payout withdrawal, held until the order filer attaches it. */
export interface RutentPayout {
  payoutRef: string;
  /** The withdrawal's operation reference. */
  withdrawalOp: string;
  accountUrn: string;
  amount: string;
  asset: string;
  destination: string;
  /** Until when the order filer can still attach it (ISO 8601). */
  attachBy: string;
  status: 'created' | 'submitted' | 'window_closed';
}
