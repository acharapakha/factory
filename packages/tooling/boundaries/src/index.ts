export { createBundleSender, matchResults } from "./bundle.ts";
export type { BundleRequest, BundleResult } from "./bundle-modules.ts";
export { CHECKS, type CheckId, type Finding, RULES, type Rule } from "./checks.ts";
export { execute } from "./command.ts";
export { FIXTURES_DIR, type FixtureMode, type FixtureResult, linkWorkspace, runFixtures } from "./fixtures.ts";
export { type CheckOutcome, type Commands, formatRun, type GateRun, runGate } from "./gate.ts";
export { depcruiseRules, GENERATED_DIR, staleFiles, writeGenerated } from "./generate.ts";
export { REGISTRY } from "./parity.ts";
export { checkProtectedOwners, PROTECTED_GLOBS, protectedSummary } from "./protected.ts";
export { scaffold } from "./scaffold.ts";
export { request } from "./worker.ts";
export { discover, KINDS, type Kind } from "./workspace.ts";

export async function collectBundleModules(request: import("./bundle-modules.ts").BundleRequest) {
  const bundler = await import("./bundle-modules.ts");
  return bundler.collectBundleModules(request);
}
