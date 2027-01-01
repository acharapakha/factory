// The newest model of each family in the installed program's own list, for a login with a plan.

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  faultsOf,
  HostProblem,
  isFields,
  privateFolder,
  removeFolder,
} from "@acharapakha/factory-platform/host-program";
import { type PoolModel, RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import type { CodexHost } from "./index.ts";
import { newestOf, quotaHome, reviewerProgram } from "./program.ts";
import { ask } from "./quota.ts";

const FAMILIES = {
  astra: { tier: "deep", effort: "high", strengths: ["research"] },
  sol: { tier: "strong", effort: "medium", strengths: ["coding", "review"] },
  luna: { tier: "fast", effort: "low", strengths: [] },
} satisfies Readonly<Record<string, Pick<PoolModel, "tier" | "effort" | "strengths">>>;
export function fastModel(list: string) {
  const { effort } = FAMILIES.luna;
  const found = newestOf(list, "luna", effort);
  return found && { model: found.model, effort };
}

/** The local server alone took up to 18 seconds to start on a busy machine. */
const TIMEOUT_MS = 60_000;

/** An API key bills each token, so only a plan counts. */
async function checkPlan(path: string, signal: AbortSignal, host: CodexHost): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "codex-login-"));
  try {
    const answer = await ask(path, await privateFolder(root), await quotaHome(), signal, true, host.launch);
    if (!answer) throw new HostProblem("transient", "no_answer");
    if (!isFields(answer.account) || answer.account.type !== "chatgpt") throw new HostProblem("auth", "login_missing");
  } finally {
    await removeFolder({ root });
  }
}

export const readModels = (
  program: string,
  stop: AbortSignal,
  host: CodexHost,
  onKnownModels?: (models: readonly PoolModel[]) => void,
) =>
  faultsOf(RuntimeFault).outward(async () => {
    const signal = AbortSignal.any([stop, AbortSignal.timeout(TIMEOUT_MS)]);
    const { path, list } = await reviewerProgram(program, TIMEOUT_MS, signal, host.run);
    const models = Object.entries(FAMILIES).flatMap(([family, facts]) => {
      const newest = newestOf(list, family, facts.effort);
      return newest ? [{ ...newest, ...facts, beyondPlan: false }] : [];
    });
    onKnownModels?.(models);
    await checkPlan(path, signal, host);
    return models;
  });
