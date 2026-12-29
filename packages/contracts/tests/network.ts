import { jest, spyOn } from "bun:test";
// The client uses fetch's call signature only. Bun also exposes a preconnect method.
export function fakeFetch(send: (url: string, init: RequestInit) => Promise<Response>) {
  const network: { fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> } = globalThis;
  return spyOn(network, "fetch").mockImplementation((input, init) => send(String(input), init ?? {}));
}
// AbortSignal.timeout uses the system clock even when JS timers are faked.
export function deadlines() {
  jest.useFakeTimers();
  return spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
    const c = new AbortController();
    setTimeout(() => c.abort(new DOMException("deadline", "TimeoutError")), Math.min(ms, 50));
    return c.signal;
  });
}
export async function expire(pending: Promise<unknown>) {
  const outcome = pending.catch((error: unknown) => error);
  await jest.advanceTimersByTimeAsync(50);
  return outcome;
}
