/** USD per million tokens. */
export type TokenRates = readonly [
  freshInput: string,
  cacheWrite5m: string,
  cacheWrite1h: string,
  cacheRead: string,
  output: string,
];

export interface ModelPrice {
  readonly provider: string;
  readonly model: string;
  readonly rates: TokenRates;
  readonly longPrompt?: { readonly aboveInputTokens: bigint; readonly rates: TokenRates };
}

export function findModelPrice(
  { provider, model }: Pick<ModelPrice, "provider" | "model">,
  models: readonly ModelPrice[],
): ModelPrice | undefined {
  return models.find((entry) => entry.provider === provider && entry.model === model);
}
