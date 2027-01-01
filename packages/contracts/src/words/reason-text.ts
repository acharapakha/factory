import words from "./en.json" with { type: "json" };

/** What a stored reason means for the owner. The code itself is always shown with it. */
export const REASONS: ReadonlyMap<string, string> = new Map(Object.entries(words.reasons));

/** When only the beginning of a code is known, the first matching prefix wins. */
export const FAMILIES = words.prefixes.map(({ start, text }) => [start, text] as const);

const STEPS: ReadonlyMap<string, string> = new Map(Object.entries(words.preparation.steps));

export const acceptMissingReason = (itemId: string) =>
  `End ${itemId} even though its workflows may still run and publish`;

export function reasonText(code: string): string {
  // What a reason names, such as an item, follows its code after a colon. Some of these have words of their own.
  const text =
    REASONS.get(code) ??
    REASONS.get(code.split(":", 2).join(":")) ??
    REASONS.get(code.split(":")[0] ?? code) ??
    FAMILIES.find(([start]) => code.startsWith(start))?.[1];
  if (code.startsWith("secret_detected:")) {
    const [, rule, path] = code.split(":");
    return `${text} Rule ${rule}${path ? ` in ${path.replaceAll("~", "/")}` : ""}`;
  }
  if (code.startsWith("change_unscannable:") || code.startsWith("scan_unavailable:")) {
    const [, kind, path] = code.split(":");
    const cause = REASONS.get(kind ?? "") ?? kind;
    return path ? `${text} ${path.replaceAll("~", "/")} — ${cause}.` : `${text} ${cause}.`;
  }
  if (code.startsWith("preparation_failed:")) {
    const [, check, step] = code.split(":");
    // Every failed check has a step, so its words explain also a check that has none of its own.
    const what = REASONS.has(`preparation_failed:${check}`) ? undefined : STEPS.get(step ?? "");
    const reason = what ? words.preparation.failed.replace("{what}", what) : text;
    return `${reason}${step ? ` The step: ${step.replaceAll("_", " ")}.` : ""} (${code})`;
  }
  return text === undefined ? code : `${text} (${code})`;
}
