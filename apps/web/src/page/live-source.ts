// The browser's live transport: talks only to the board's own server, using the session cookie and origin key.
import { isId } from "./commands.ts";
import type { FactorySource, ReadQuery, ReadResult, SignInResult } from "./source.ts";

/** Kept for this origin alone, so no other port gets it. The cookie opens nothing without it. */
const KEY = "board-key";

const get = (path: string, signal: AbortSignal) =>
  fetch(path, { headers: { "X-Board-Key": localStorage.getItem(KEY) ?? "" }, signal });

async function readBoard(signal: AbortSignal): Promise<ReadResult<"board">> {
  try {
    const response = await get("/data/board", signal);
    if (response.ok) return { ok: true, value: await response.json(), at: new Date().toISOString() };
    if (response.status === 401) {
      await response.text();
      return { ok: false, problem: "signed_out" };
    }
    const { problem } = await response.json();
    return { ok: false, problem: problem === "login_refused" ? problem : "no_answer" };
  } catch {
    return { ok: false, problem: "offline" };
  }
}

async function readJson<K extends Exclude<ReadQuery["kind"], "board">>(
  path: string,
  signal: AbortSignal,
): Promise<ReadResult<K>> {
  try {
    const response = await get(path, signal);
    if (response.ok) return { ok: true, value: await response.json(), at: new Date().toISOString() };
    await response.text();
  } catch {
    // Reported below, like every other answer that is none.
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
    async read<Q extends ReadQuery>(query: Q, signal: AbortSignal): Promise<ReadResult<Q["kind"]>> {
      switch (query.kind) {
        case "board":
          return (await readBoard(signal)) as ReadResult<Q["kind"]>;
        case "approval":
          if (!isId(query.approvalId)) return { ok: false, problem: "no_answer" };
          return (await readJson<"approval">(`/data/approvals/${query.approvalId}`, signal)) as ReadResult<Q["kind"]>;
        case "usage":
          return (await readJson<"usage">(`/data/usage/${query.itemId}`, signal)) as ReadResult<Q["kind"]>;
        case "queue":
          return (await readJson<"queue">(query.askNow ? "/data/queue/now" : "/data/queue", signal)) as ReadResult<
            Q["kind"]
          >;
      }
    },
    signIn,
    changes: () => () => {},
  };
}
