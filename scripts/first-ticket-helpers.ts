// Loaded with --import only in the disposable project's worker. It shortens a helper's time for the timeout case, and
// stops the worker right after a transaction for the cases that kill it.
import { existsSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import * as work from "../packages/domain/work/src/index.ts";
import * as db from "../packages/platform-db/src/index.ts";

// biome-ignore lint/suspicious/noUndeclaredEnvVars: Only the stand-in worker gets this folder.
const outside = process.env.FIRST_TICKET_OUTSIDE ?? "";
export const delegationDefaults = {
  ...work.delegationDefaults,
  ...(existsSync(join(outside, "timeout")) && { helperTimeMs: 60_000 }),
};
export const { delegationTransition } = work;
export const { readTogether, readStageRuntime, recordIndexedDelegation, recordStageFinal } = db;

// Lose the reply only after the actual transaction committed. On retry the test has removed the stop.
async function stopAt(step: string) {
  const stop = join(outside, step);
  if (!existsSync(stop)) return;
  writeFileSync(`${stop}.ready`, "");
  while (existsSync(stop)) await pause(100);
}
export const recordDelegationDecision: typeof db.recordDelegationDecision = async (...args) => {
  const saved = await db.recordDelegationDecision(...args);
  await stopAt("requested");
  return saved;
};
export const recordDelegationEnd: typeof db.recordDelegationEnd = async (...args) => {
  await db.recordDelegationEnd(...args);
  if (args[2] === 1) await stopAt("sealed");
};

registerHooks({
  resolve(name, context, next) {
    if (
      context.parentURL?.endsWith("/pipeline/src/activities/delegation.ts") &&
      (name === "@acharapakha/factory-platform-db" || name === "@acharapakha/factory-domain/work")
    )
      return { url: import.meta.url, shortCircuit: true };
    return next(name, context);
  },
});
