/** Parameters for {@link RutentPayoutClient.createPayout}. */
export interface CreateRutentPayoutParams {
  /** The rutent order this pays, as rutent issued it. */
  orderId: string;
  /** Your own account to pay from (it must hold the bUSDC). */
  accountUrn: string;
  /** bUSDC in 6-decimal minor units, a positive integer string. */
  amount: string;
  /**
   * The rutent reserve the order names: `0x` plus 64 hex characters. Bloque
   * accepts only this environment's reserve.
   */
  destination: string;
}

/** A created payout withdrawal, held until the order filer attaches it. */
export interface RutentPayout {
  orderId: string;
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
