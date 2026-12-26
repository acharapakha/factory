// The browser's live transport: talks only to the board's own server, using the session cookie and origin key.
import { isId } from "./commands.ts";
import type { FactorySource, ReadQuery, ReadResult, SignInResult } from "./source.ts";

/** Kept for this origin alone, so no other port gets it. The cookie opens nothing without it. */
const KEY = "board-key";

function pathFor(query: ReadQuery) {
  switch (query.kind) {
    case "board":
      return "/data/board";
    case "approval":
      return isId(query.approvalId) ? `/data/approvals/${query.approvalId}` : undefined;
    case "usage":
      return isId(query.itemId) ? `/data/usage/${query.itemId}` : undefined;
    case "queue":
      return query.askNow ? "/data/queue/now" : "/data/queue";
  }
}

async function read<Q extends ReadQuery>(query: Q, signal: AbortSignal): Promise<ReadResult<Q["kind"]>> {
  const path = pathFor(query);
  if (!path) return { ok: false, problem: "no_answer" };
  const response = await fetch(path, { headers: { "X-Board-Key": localStorage.getItem(KEY) ?? "" }, signal });
  if (response.status === 401) return { ok: false, problem: "signed_out" };
  if (response.ok) return { ok: true, value: await response.json(), at: new Date().toISOString() };
  if (query.kind === "board" && (await response.json()).problem === "login_refused") {
    return { ok: false, problem: "login_refused" };
  }
  return { ok: false, problem: "no_answer" };
}

async function signIn(code: string, signal: AbortSignal): Promise<SignInResult> {
  try {
    const response = await fetch("/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
      signal,
    });
    const { key, problem } = await response.json();
    if (response.ok) {
      signal.throwIfAborted();
      localStorage.setItem(KEY, key);
      return { ok: true };
    }
    return { ok: false, problem: typeof problem === "string" ? problem : "refused" };
  } catch {
    return { ok: false, problem: "offline" };
  }
}

/** Reads from the board's own server. No live change stream exists yet, so `changes` is a no-op seam. */
export function liveSource(): FactorySource {
  return {
    read,
    signIn,
    changes: () => () => {},
  };
}
