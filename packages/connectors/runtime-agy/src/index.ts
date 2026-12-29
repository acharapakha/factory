// Antigravity's program on the host, started with its own tools off so that it acts only through the factory's tool
// servers. `agyRuntime` is what a worker uses. The rest are its parts, for the tests of each.

export { type Evidence, outcomeOf } from "@acharapakha/factory-platform/host-program/check";
export { runCheck } from "./check.ts";
export type { AgyHost } from "./host.ts";
export { openSession, type SessionPlan } from "./process.ts";
export { checkAbove, checkUserPrograms, confirmProgram, type Program, programReader, userHome } from "./program.ts";
export { readQuota } from "./quota.ts";
export {
  type AgyPins,
  type AgyRuntime,
  type AgyRuntimeOptions,
  type AgyValues,
  agyProvider,
  agyRuntime,
  createAgyProvider,
} from "./runtime.ts";
export { ADAPTER_VERSION, createRunFolder, fixSettings, type Settings } from "./settings.ts";
