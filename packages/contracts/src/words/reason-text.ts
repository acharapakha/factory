import words from "./en.json" with { type: "json" };

/** What a stored reason means for the owner. The code itself is always shown with it. */
export const REASONS: ReadonlyMap<string, string> = new Map(Object.entries(words.reasons));

/** When only the beginning of a code is known, the first matching prefix wins. */
export const FAMILIES = words.prefixes.map(({ start, text }) => [start, text] as const);

export const acceptMissingReason = (itemId: string) =>
  `End ${itemId} even though its workflows may still run and publish`;

export function reasonText(code: string): string {
  // What a reason names, such as an item, follows its code after a colon. Some of these have words of their own.
  const text =
    REASONS.get(code) ??
    REASONS.get(code.split(":")[0] ?? code) ??
    FAMILIES.find(([start]) => code.startsWith(start))?.[1];
  if (code.startsWith("secret_detected:")) {
    const [, rule, path] = code.split(":");
    return `${text} Rule ${rule}${path ? ` in ${path.replaceAll("~", "/")}` : ""}`;
  }
  return text === undefined ? code : `${text} (${code})`;
}
