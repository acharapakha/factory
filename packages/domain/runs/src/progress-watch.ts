const silenceMs = 10 * 60_000;
const failures = 5;

type Activity =
  | { type: "tick" | "assistant.text" }
  | { type: "tool.requested"; tool: string; callId: string }
  | { type: "tool.completed"; tool: string; callId: string; status: "ok" | "denied" | "error" };

interface Watch {
  readonly last: number;
  readonly silent: boolean;
  readonly open: ReadonlyMap<string, string>;
  readonly streak: { tool: string; status: string; count: number } | undefined;
}

export function createProgressWatch(now: number): Watch {
  return { last: now, silent: false, open: new Map(), streak: undefined };
}

type Notice =
  { kind: "silent"; elapsedMs: number } | { kind: "failing"; count: number } | { kind: "resumed" | "recovered" };

/** One invocation. Only a matching answer closes a call and contributes to the sequence of results. */
export function observeProgress(watch: Watch, event: Activity, now: number): { watch: Watch; notice?: Notice } {
  const { open, streak, silent } = watch;
  if (event.type === "tick") {
    const elapsedMs = now - watch.last;
    if (silent || open.size || elapsedMs < silenceMs) return { watch };
    return { watch: { ...watch, silent: true }, notice: { kind: "silent", elapsedMs } };
  }
  const active = { ...watch, last: now, silent: false };
  if (event.type === "tool.completed") {
    if (open.get(event.callId) !== event.tool) return { watch };
    const pending = new Map(open);
    pending.delete(event.callId);
    const { tool, status } = event;
    const same = streak?.tool === tool && streak.status === status;
    const count = same ? streak.count + 1 : 1;
    const next = { ...active, open: pending, streak: status === "ok" ? undefined : { tool, status, count } };
    if (count === failures) return { watch: next, notice: { kind: "failing", count } };
    if (!same && streak && streak.count >= failures) return { watch: next, notice: { kind: "recovered" } };
    return { watch: next };
  }
  if (event.type === "tool.requested") active.open = new Map(open).set(event.callId, event.tool);
  return silent ? { watch: active, notice: { kind: "resumed" } } : { watch: active };
}

export function hasProgressWarning(watch: Watch): boolean {
  return watch.silent || (watch.streak?.count ?? 0) >= failures;
}
