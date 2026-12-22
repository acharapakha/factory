export const defaults = { headers: 5_000, body: 10_000, admission: 5_000, tool: 30_000, scan: 10_000 };
export type Timeouts = Readonly<Partial<typeof defaults>>;
export const expired = Symbol("expired");

// Cancellation is cooperative. Race the work as well so a late settlement cannot resume the request.
export async function within<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T | typeof expired> {
  const controller = new AbortController();
  const end = performance.now() + ms;
  const deadline = Promise.withResolvers<typeof expired>();
  const timer = setTimeout(() => {
    deadline.resolve(expired);
    controller.abort();
  }, ms);
  try {
    const value = await Promise.race([deadline.promise, work(controller.signal)]);
    // A synchronous callback can hold the event loop past the timer.
    if (performance.now() >= end) {
      controller.abort();
      return expired;
    }
    return value;
  } finally {
    clearTimeout(timer);
  }
}
