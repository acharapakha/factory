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

/** Reads from the board's own server. */
export function liveSource(): FactorySource {
  let lastKey = "";
  let temporary = false;
  function sessionKey() {
    if (!temporary) {
      try {
        lastKey = localStorage.getItem(KEY) ?? "";
      } catch {
        // Storage can become unavailable between two reads.
      }
    }
    return lastKey;
  }

  async function read<Q extends ReadQuery>(query: Q, signal: AbortSignal): Promise<ReadResult<Q["kind"]>> {
    const path = pathFor(query);
    if (!path) return { ok: false, problem: "no_answer" };
    const response = await fetch(path, { headers: { "X-Board-Key": sessionKey() }, signal });
    if (response.status === 401) return { ok: false, problem: "signed_out" };
    if (response.ok) return { ok: true, value: await response.json(), at: new Date().toISOString() };
    if ((query.kind === "board" || query.kind === "queue") && (await response.json()).problem === "login_refused") {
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
        lastKey = key;
        try {
          localStorage.setItem(KEY, key);
          temporary = localStorage.getItem(KEY) !== key;
        } catch {
          // The code was already consumed. A previous key may still be readable.
          temporary = true;
        }
        return { ok: true };
      }
      return { ok: false, problem: typeof problem === "string" ? problem : "refused" };
    } catch {
      return { ok: false, problem: "offline" };
    }
  }

  async function endSession(signal: AbortSignal) {
    const key = sessionKey();
    const response = await fetch("/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Board-Key": key },
      body: "{}",
      signal,
    });
    if (!response.ok && response.status !== 401) return false;
    lastKey = "";
    temporary = false;
    try {
      if (localStorage.getItem(KEY) === key) localStorage.removeItem(KEY);
    } catch {
      // The server no longer accepts the pair, even if storage is blocked.
    }
    return true;
  }

  return { read, signIn, endSession, changes: () => () => {} };
}
