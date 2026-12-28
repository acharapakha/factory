const silenceMs = 10 * 60_000;
/** Without activity for this long, a turn ends. */
const defaultQuietMs = 12 * 60_000;
const failures = 5;
const loop = 20;

type Activity =
  | { type: "tick" | "working" | "assistant.text" }
  | { type: "tool.requested"; tool: string; callId: string }
  | {
      type: "tool.completed";
      tool: string;
      callId: string;
      status: "ok" | "denied" | "error";
      identicalFailures?: number;
    };

interface Watch {
  readonly graceMs: number;
  readonly last: number;
  readonly warnedAt?: number;
  readonly ended?: boolean;
  readonly open: ReadonlyMap<string, string>;
  readonly streak: { tool: string; status: string; count: number } | undefined;
}

/** `quietMs`: how much silence ends the turn, for a program that can work longer without showing it. It only lengthens. */
export function createProgressWatch(now: number, quietMs = defaultQuietMs): Watch {
  const limitMs = Number.isFinite(quietMs) ? Math.max(quietMs, defaultQuietMs) : defaultQuietMs;
  return { graceMs: limitMs - silenceMs, last: now, open: new Map(), streak: undefined };
}

type Notice =
  { kind: "silent"; elapsedMs: number } | { kind: "failing"; count: number } | { kind: "resumed" | "recovered" };

/** One invocation. Only a matching answer closes a call and contributes to the sequence of results. */
export function observeProgress(
  watch: Watch,
  event: Activity,
  now: number,
): { watch: Watch; notice?: Notice; end?: "progress_silent" | "progress_loop" } {
  if (watch.ended) return { watch };
  const { open, streak, warnedAt } = watch;
  if (event.type === "tick") {
    const elapsedMs = now - watch.last;
    if (open.size || elapsedMs < silenceMs) return { watch };
    if (warnedAt !== undefined) {
      if (now - warnedAt < watch.graceMs) return { watch };
      return { watch: { ...watch, ended: true }, end: "progress_silent" };
    }
    return { watch: { ...watch, warnedAt: now }, notice: { kind: "silent", elapsedMs } };
  }
  const active = { graceMs: watch.graceMs, last: now, open, streak };
  if (event.type === "tool.completed") {
    if (open.get(event.callId) !== event.tool) return { watch };
    const pending = new Map(open);
    pending.delete(event.callId);
    const { tool, status } = event;
    const same = streak?.tool === tool && streak.status === status;
    const count = same ? streak.count + 1 : 1;
    const next = { ...active, open: pending, streak: status === "ok" ? undefined : { tool, status, count } };
    if (count >= loop && (event.identicalFailures === undefined || event.identicalFailures >= loop))
      return { watch: { ...next, ended: true }, end: "progress_loop" };
    if (count === failures) return { watch: next, notice: { kind: "failing", count } };
    if (!same && streak && streak.count >= failures) return { watch: next, notice: { kind: "recovered" } };
    return { watch: next };
  }
  if (event.type === "tool.requested") active.open = new Map(open).set(event.callId, event.tool);
  return warnedAt !== undefined ? { watch: active, notice: { kind: "resumed" } } : { watch: active };
}

export function hasProgressWarning(watch: Watch): boolean {
  return watch.warnedAt !== undefined || (watch.streak?.count ?? 0) >= failures;
}
