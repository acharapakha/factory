/** How long the cleanup may hold back the reason of a failure. The process ends right after it. */
const CLOSE_WITHIN_MS = 5_000;

/** Closes what was opened, the last first. After a failure it is given up when it takes too long. */
export async function closeAll(opened: readonly (() => Promise<unknown>)[], failed: boolean): Promise<void> {
  const closed = (async () => {
    for (const close of opened.toReversed()) {
      try {
        await close();
      } catch {
        // The others are still closed, and the caller's own failure is the one to report.
      }
    }
  })();
  const limit = Promise.withResolvers<void>();
  const timer = failed ? setTimeout(limit.resolve, CLOSE_WITHIN_MS) : undefined;
  await Promise.race([closed, limit.promise]);
  clearTimeout(timer);
}
