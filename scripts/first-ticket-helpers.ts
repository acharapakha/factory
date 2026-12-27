// Loaded with --import only in the disposable project's setup, worker and runner. The setting is still pending:
// neither a project file nor a stored settings snapshot may contain it. Supply the same value after validation
// to the workflow, assembly and admission, and include the tool in both the release and the runner's probe.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { delegationDefaults } from "../packages/domain/work/src/index.ts";
import { SERVED_TOOLS } from "../packages/features/projects/src/api/index.ts";
import * as host from "../packages/features/session/src/activities/host/index.ts";
import * as settings from "../packages/features/settings/src/activities/index.ts";
import * as db from "../packages/platform-db/src/index.ts";

assert.ok(Array.isArray(SERVED_TOOLS) && !SERVED_TOOLS.includes("delegate"));
SERVED_TOOLS.unshift("delegate");

export const createSessionHost: typeof host.createSessionHost = (options) =>
  host.createSessionHost({ ...options, factoryTools: ["delegate", ...options.factoryTools] });
export {
  liveAnswers,
  parseAccountEmails,
  profileCheck,
  removeEndedMirrors,
} from "../packages/features/session/src/activities/host/index.ts";

// biome-ignore lint/suspicious/noUndeclaredEnvVars: Only the stand-in worker gets this folder.
const outside = process.env.FIRST_TICKET_OUTSIDE ?? "";
const delegation = {
  ...delegationDefaults,
  enabled: true,
  helperTimeMs: existsSync(join(outside, "timeout")) ? 60_000 : delegationDefaults.helperTimeMs,
};
function enabled<T extends { values: object }>(snapshot: T) {
  return { ...snapshot, values: { ...snapshot.values, "project.delegation": delegation } };
}
export const takeSnapshot: typeof settings.takeSnapshot = async (...args) =>
  enabled(await settings.takeSnapshot(...args));
export const settingsActivities: typeof settings.settingsActivities = (options) => {
  const snapshot = settings.settingsActivities(options)["settings.snapshot.v1"];
  return { "settings.snapshot.v1": async (request) => enabled(await snapshot(request)) };
};

export const readTogether: typeof db.readTogether = (context, work) =>
  db.readTogether(context, (read) =>
    work({
      ...read,
      async settingsSnapshotByRef(ref) {
        const snapshot = await read.settingsSnapshotByRef(ref);
        return snapshot && enabled(snapshot);
      },
    }),
  );
export { readStageRuntime, recordStageFinal } from "../packages/platform-db/src/index.ts";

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
    const from = context.parentURL;
    if (
      (from?.endsWith("/apps/runner/src/bindings/session.ts") &&
        name === "@acharapakha/factory-features/session/activities/host") ||
      (from?.endsWith("/apps/worker/src/bindings/activities.ts") &&
        name === "@acharapakha/factory-features/settings/activities") ||
      (from?.endsWith("/pipeline/src/activities/delegation.ts") && name === "@acharapakha/factory-platform-db")
    )
      return { url: import.meta.url, shortCircuit: true };
    return next(name, context);
  },
});
