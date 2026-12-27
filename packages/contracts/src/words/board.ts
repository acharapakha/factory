export type State = "stuck" | "needs_you" | "waiting" | "working" | "unknown" | "delivered" | "failed" | "cancelled";
/** Each state has a word and a shape, so that nobody has to tell colours apart. */
export const looks: Readonly<Record<State, { readonly word: string; readonly mark: string }>> = {
  stuck: { word: "Stuck", mark: "▲" },
  needs_you: { word: "Needs you", mark: "◆" },
  waiting: { word: "Waiting", mark: "◷" },
  working: { word: "Working", mark: "●" },
  unknown: { word: "State unknown", mark: "?" },
  delivered: { word: "Delivered", mark: "✓" },
  failed: { word: "Failed", mark: "×" },
  cancelled: { word: "Cancelled", mark: "–" },
};

export const FAILURES: Readonly<Record<string, string>> = {
  timeout: "It took too long.",
  unavailable: "It could not be reached.",
  rate_limited: "The limit of the plan or of the tracker is reached for now.",
  unauthenticated: "The login to it no longer works. Sign in to it again.",
  forbidden: "The login may not read these tickets.",
  malformed_payload: "Its answer contradicted itself or had an unknown form, so nothing of it was used.",
  unsupported: "The factory can't list the tickets of this tracker.",
};
export const failureText = (reason: string) =>
  (Object.hasOwn(FAILURES, reason) ? FAILURES[reason] : undefined) ?? `Reason: ${reason}.`;
