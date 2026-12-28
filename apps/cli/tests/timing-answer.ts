// The server of terminal-fixture.ts imports this. It is apart because the bundle check cannot read a longer script.

/** Binds GetWorkTiming as TIMING says: an answer, null for a refusal, or "lost" for a connection that drops. */
export function answerTiming(bindings: [string, () => unknown][], cut: () => void) {
  const { TIMING } = process.env;
  if (!TIMING) return;
  const answer: unknown = JSON.parse(TIMING);
  bindings.push(["GetWorkTiming", () => (answer === "lost" ? cut() : (answer ?? undefined))]);
}
