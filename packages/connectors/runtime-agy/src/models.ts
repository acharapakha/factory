// The first Gemini model of each family in the installed program's own list. The effort is part of the model's name.

import { faultsOf, HostProblem } from "@acharapakha/factory-platform/host-program";
import { type PoolModel, type ProviderConnector, RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { ask, checkUserPrograms, readVersion, userHome } from "./program.ts";

const FAMILIES: Readonly<Record<string, Pick<PoolModel, "tier" | "effort" | "strengths">>> = {
  neon: { tier: "deep", effort: "high", strengths: ["research"] },
  carbon: { tier: "strong", effort: "medium", strengths: ["coding", "review"] },
  hydrogen: { tier: "fast", effort: "low", strengths: [] },
};
const TIMEOUT_MS = 20_000;

export const readModels: ProviderConnector["models"] = (path, signal) =>
  faultsOf(RuntimeFault).outward(async () => {
    // Before it may touch the user's login. An old one could delete that.
    if (!(await readVersion(path, TIMEOUT_MS, signal))) throw new HostProblem("transient", "no_answer");
    const home = userHome();
    // Even this question starts the tool servers of the user.
    await checkUserPrograms({ path }, home, TIMEOUT_MS, signal);
    const said = await ask(path, ["models"], TIMEOUT_MS, signal, home);
    const rows = (said ?? "").split("\n").map((row) => row.split("\t"));
    const models = Object.entries(FAMILIES).flatMap(([family, facts]) => {
      const name = new RegExp(`^gemini-(?:[\\d.]+-)?${family}-${facts.effort}$`);
      const [model, description] = rows.find(([id = ""]) => name.test(id)) ?? [];
      return model && description ? [{ model, description, ...facts, beyondPlan: false }] : [];
    });
    // Without a login the program lists nothing.
    if (models.length === 0) throw new HostProblem("auth", "login_missing");
    return models;
  });
