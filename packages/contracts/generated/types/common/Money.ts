/**
 * An exact decimal amount with its currency or unit; never a binary floating-point number.
 */
export interface Money {
  amount: string;
  currency: string;
}
