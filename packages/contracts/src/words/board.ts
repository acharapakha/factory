import words from "./en.json" with { type: "json" };

export type State =
  "stuck" | "needs_you" | "waiting" | "working" | "unknown" | "delivered" | "failed" | "cancelled" | "taken_over";
/** Each state has a word and a shape, so that nobody has to tell colours apart. */
export const looks: Readonly<Record<State, { readonly word: string; readonly mark: string }>> = words.looks;

export const FAILURES: Readonly<Record<string, string>> = words.failures;
export const failureText = (reason: string) =>
  (Object.hasOwn(FAILURES, reason) ? FAILURES[reason] : undefined) ?? `Reason: ${reason}.`;
