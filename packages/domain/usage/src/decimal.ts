/** A nonnegative decimal whose scale is a power of ten. */
export interface Decimal {
  readonly coefficient: bigint;
  readonly scale: bigint;
}

export const whole = (coefficient: bigint): Decimal => ({ coefficient, scale: 1n });

export function parseDecimal(text: string, exponent = 0): Decimal | undefined {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (match?.[1] === undefined) return undefined;
  const fraction = match[2] ?? "";
  const coefficient = BigInt(match[1] + fraction);
  const places = fraction.length - exponent;
  return places < 0 ? whole(coefficient * 10n ** BigInt(-places)) : { coefficient, scale: 10n ** BigInt(places) };
}

export function add(a: Decimal, b: Decimal): Decimal {
  const [finer, coarser] = a.scale >= b.scale ? [a, b] : [b, a];
  return {
    coefficient: finer.coefficient + coarser.coefficient * (finer.scale / coarser.scale),
    scale: finer.scale,
  };
}

export function atLeast(a: Decimal, b: Decimal): boolean {
  return a.coefficient * b.scale >= b.coefficient * a.scale;
}

export function formatUsd({ coefficient, scale }: Decimal): string {
  const cents = (coefficient * 200n + scale) / (scale * 2n);
  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}
