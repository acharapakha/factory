import { useCallback, useEffect, useState } from "react";
import type { ApprovalDetail, Board, ItemUsage, OpenApproval, ReadProblem } from "../reads.ts";
import { isId } from "./commands.ts";

/** `offline`: the board's own server does not answer. */
export type Problem = ReadProblem | "offline";
export type Connection =
  | { readonly state: "loading" }
  | { readonly state: "signed_out" }
  | { readonly state: "failed"; readonly problem: Problem }
  /** With a problem, the board is the last one that arrived. */
  | { readonly state: "shown"; readonly board: Board; readonly problem?: Problem };

const EVERY_MS = 5_000;
/** Kept for this origin alone, so no other port gets it. The cookie opens nothing without it. */
const KEY = "board-key";
export const keepKey = (key: string) => localStorage.setItem(KEY, key);

const WITHIN_MS = 15_000;
export const get = (path: string, signal: AbortSignal) =>
  fetch(path, { headers: { "X-Board-Key": localStorage.getItem(KEY) ?? "" }, signal });

type Answer = { readonly board: Board } | { readonly problem: Problem | "signed_out" };
async function ask(): Promise<Answer> {
  try {
    const response = await get("/data/board", AbortSignal.timeout(WITHIN_MS));
    if (response.ok) return { board: await response.json() };
    if (response.status === 401) return { problem: "signed_out" };
    const { problem } = await response.json();
    return { problem: problem === "login_refused" ? problem : "no_answer" };
  } catch {
    return { problem: "offline" };
  }
}

function next(before: Connection, answer: Answer): Connection {
  if ("board" in answer) return { state: "shown", board: answer.board };
  if (answer.problem === "signed_out") return { state: "signed_out" };
  const { problem } = answer;
  return before.state === "shown" ? { ...before, problem } : { state: "failed", problem };
}

/** Asks again a while after each answer, and not at all while nobody can see the page or nobody is signed in. */
export function useBoard(): readonly [Connection, signedIn: () => void] {
  const [connection, set] = useState<Connection>({ state: "loading" });
  const signedOut = connection.state === "signed_out";
  useEffect(() => {
    if (signedOut) return;
    let over = false;
    let asking = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = async () => {
      if (over || asking || document.hidden) return;
      clearTimeout(timer);
      asking = true;
      const answer = await ask();
      asking = false;
      if (over) return;
      set((before) => next(before, answer));
      timer = setTimeout(go, EVERY_MS);
    };
    void go();
    document.addEventListener("visibilitychange", go);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", go);
    };
  }, [signedOut]);
  return [connection, useCallback(() => set({ state: "loading" }), [])];
}

/** What an approval asks. While it is not `read`, the page asks again by itself. */
export type Asked =
  { readonly state: "loading" | "unreadable" } | { readonly state: "read"; readonly detail: ApprovalDetail };

async function askApproval(approvalId: string, signal: AbortSignal): Promise<ApprovalDetail | undefined> {
  if (!isId(approvalId)) return undefined;
  try {
    const response = await get(`/data/approvals/${approvalId}`, signal);
    return response.ok ? await response.json() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads the approval that has this digest. An answer about another one is never given out as this one. It reads again
 * when the board says something else about whether a decision is possible, until both say the same.
 */
export function useApproval({ approvalId, scopeDigest, decidable }: OpenApproval): Asked {
  const [asked, set] = useState<Asked>({ state: "loading" });
  useEffect(() => {
    const over = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const go = async () => {
      const detail = await askApproval(approvalId, AbortSignal.any([over.signal, AbortSignal.timeout(WITHIN_MS)]));
      if (over.signal.aborted) return;
      const same = detail?.approvalId === approvalId && detail.scopeDigest === scopeDigest && detail.pending;
      set(same ? { state: "read", detail } : { state: "unreadable" });
      // The digest covers the rest, so one full answer stays true.
      const whole =
        same &&
        detail.decidable === decidable &&
        detail.change.state !== "unreadable" &&
        detail.critical.state !== "unknown";
      if (!whole) timer = setTimeout(go, EVERY_MS);
    };
    void go();
    return () => {
      over.abort();
      clearTimeout(timer);
    };
  }, [approvalId, scopeDigest, decidable]);
  return asked;
}

/** What an item used, and when that was read. An agent at work uses more in the meantime. */
export type Used =
  | { readonly state: "loading" | "unreadable" }
  | { readonly state: "read"; readonly usage: ItemUsage; readonly at: string };

async function askUsage(itemId: string, signal: AbortSignal): Promise<Used> {
  try {
    const response = await get(`/data/usage/${itemId}`, signal);
    if (response.ok) return { state: "read", usage: await response.json(), at: new Date().toISOString() };
  } catch {
    // Said below, like every other answer that is none.
  }
  return { state: "unreadable" };
}

/** Reads once when the page opens and once at each new step of the item. A read that failed is not repeated. */
export function useUsage(itemId: string, step: string): Used {
  const [used, set] = useState<Used>({ state: "loading" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new step is a reason to read
  useEffect(() => {
    const over = new AbortController();
    const go = async () => {
      const answer = await askUsage(itemId, AbortSignal.any([over.signal, AbortSignal.timeout(WITHIN_MS)]));
      if (!over.signal.aborted) set(answer);
    };
    void go();
    return () => over.abort();
  }, [itemId, step]);
  return used;
}

/** The present moment, for the ages on the page. A page that comes back into sight knows at once how old it is. */
export function useNow(everyMs: number): number {
  const [now, set] = useState(Date.now);
  useEffect(() => {
    const look = () => set(Date.now());
    const timer = setInterval(look, everyMs);
    document.addEventListener("visibilitychange", look);
    addEventListener("pageshow", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      removeEventListener("pageshow", look);
    };
  }, [everyMs]);
  return now;
}
