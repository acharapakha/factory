import { emptyRegistry, type Registry as VerbRegistry } from "./registry.ts";
import type { LocalTickets, toolServer } from "./tool-server.ts";
import { type FactoryOptions, factoryRegistry } from "./verbs.ts";

export { agentBinding, commandVerb, createCommands, environmentBinding } from "./commands.ts";
export type { Io, Outcome, Verb } from "./registry.ts";

export interface Registry extends VerbRegistry {
  connect(transport: Parameters<ReturnType<typeof toolServer>["connect"]>[0]): Promise<void>;
}

export function createRegistry(
  env: NodeJS.ProcessEnv = process.env,
  options?: FactoryOptions & { binding?: Parameters<typeof factoryRegistry>[0] },
): Registry {
  const registry = emptyRegistry(env);
  if (options?.binding) factoryRegistry(options.binding, { ...options, env }, registry);
  return {
    ...registry,
    async connect(transport) {
      const { toolServer } = await import("./tool-server.ts");
      await toolServer(env, options?.runSuite, options?.clock).connect(transport);
    },
  };
}

export async function createTicketToolServer(
  env: NodeJS.ProcessEnv,
  local: LocalTickets,
  clock?: FactoryOptions["clock"],
) {
  const { toolServer } = await import("./tool-server.ts");
  return toolServer(env, undefined, clock, local);
}
