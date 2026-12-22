/**
 * An exact decimal amount with its ISO 4217 currency code; never a binary floating-point number.
 */
export interface Money {
  amount: string;
  currency: string;
}
