import type { gate, Login } from "./runner.ts";

const RECHECK_MS = 5_000;
/** A restart of the database takes less. A program that waits for longer would only look alive. */
const LOST_AFTER_MS = 60_000;

/**
 * Opens the gate again when the database is back. The gate closes when its connection drops, and calls are refused
 * meanwhile. `lost` is called once, when the database stayed away for a minute. The answer ends the watch.
 */
export function keepReady(
  ready: Pick<ReturnType<typeof gate>, "open" | "selfCheck">,
  login: Login,
  lost: () => void,
): () => void {
  let since: number | undefined;
  let checking = false;
  const watch = setInterval(async () => {
    if (ready.open) {
      since = undefined;
      return;
    }
    since ??= Date.now();
    if (Date.now() - since >= LOST_AFTER_MS) {
      clearInterval(watch);
      lost();
    } else if (!checking) {
      checking = true;
      if (await ready.selfCheck(login).catch(() => false)) since = undefined;
      checking = false;
    }
  }, RECHECK_MS);
  return () => clearInterval(watch);
}
