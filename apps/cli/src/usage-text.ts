/** What the server counted for an item. A unit that is absent is not known. */
interface Usage {
  readonly quantitiesByUnit: readonly { readonly unit: string; readonly quantity: number }[];
}

export function span(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  if (minutes < 1) return "less than a minute";
  if (hours < 1) return `${minutes} min`;
  return hours < 48 ? `${hours} h ${minutes % 60} min` : `${Math.floor(hours / 24)} days`;
}

/** Agent time and tokens. New and cached input stand apart, because a cached token is far cheaper. */
export function usageLines({ quantitiesByUnit }: Usage): string[] {
  const amount = (unit: string) => quantitiesByUnit.find((quantity) => quantity.unit === unit)?.quantity;
  const count = (unit: string) => amount(unit)?.toLocaleString("en-US") ?? "unknown";
  const seconds = amount("agent_seconds") ?? 0;
  const [turns, missing] = [amount("turns") ?? 0, amount("turns_without_tokens") ?? 0];
  const tokens =
    amount("output_tokens") === undefined
      ? "None counted yet"
      : `${count("new_input_tokens")} new input, ${count("cached_input_tokens")} cached input, ${count("output_tokens")} output`;
  const without = `. Without ${missing} of ${turns} turns: still at work, failed, or no numbers arrived`;
  return [
    ...(seconds > 0 ? [`Agent time: ${span(Math.floor(seconds / 60))}`] : []),
    ...(turns > 0 ? [`Tokens: ${tokens}${missing > 0 ? without : ""}`] : []),
  ];
}
