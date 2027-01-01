// The models that the installed program offers. The program answers `/model` itself, without a model turn.

import { tmpdir } from "node:os";
import { faultsOf, HostProblem, isFields, runBriefly } from "@acharapakha/factory-platform/host-program";
import { type PoolModel, type ProviderConnector, RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { readClaudeAccount } from "./account.ts";
import type { ClaudeHost } from "./index.ts";
import { commandArguments, EFFORTS, sessionEnvironment } from "./settings.ts";

/** The program's name for the newest model of a family, and what the factory uses that family for. */
const FAMILIES: Readonly<Record<string, Omit<PoolModel, "model" | "beyondPlan">>> = {
  fable: { tier: "deep", effort: "high", strengths: ["research"], description: "Claude's most capable model" },
  opus: { tier: "strong", effort: "medium", strengths: ["coding", "review"], description: "Claude's model for coding" },
  haiku: { tier: "fast", effort: "low", strengths: [], description: "Claude's fast model for easy tasks" },
};
const TIMEOUT_MS = 20_000;
/** Any more words, such as "Draws from usage credits", count as a cost beyond the plan. */
const ANSWER = /^Set model to `([A-Z][a-z]+ \d+(?:\.\d+)?)`(?: \(default\))? for this session only(.*)$/s;

export const readModels = (
  path: string,
  signal: AbortSignal,
  host?: ClaudeHost,
): ReturnType<ProviderConnector["models"]> =>
  faultsOf(RuntimeFault).outward(async () => {
    const env = sessionEnvironment(process.env, tmpdir());
    const ask = async (family: string) => {
      const command = { path, args: commandArguments(`/model ${family}`), env, cwd: "/", input: "" };
      const said = await (host?.runBriefly ?? runBriefly)(command, TIMEOUT_MS, signal);
      if (!said) throw new HostProblem("transient", "no_answer");
      const answer: unknown = JSON.parse(said);
      const [, name, more] =
        (isFields(answer) && typeof answer.result === "string" && ANSWER.exec(answer.result)) || [];
      return name && { model: `claude-${name.toLowerCase().replace(/[ .]/g, "-")}`, beyondPlan: more !== "" };
    };
    const account = await readClaudeAccount(path, undefined, host?.runBounded);
    if (account.state === "unreadable") throw new HostProblem("transient", "no_answer");
    // An API key bills each token, so only a plan counts.
    if (account.state === "signed_out" || !account.subscriptionKind) throw new HostProblem("auth", "login_missing");
    const found = await Promise.all(
      Object.entries(FAMILIES).map(async ([family, facts]) => {
        const model = await ask(family);
        return model ? [{ ...model, ...facts, efforts: EFFORTS }] : [];
      }),
    );
    return found.flat();
  });
