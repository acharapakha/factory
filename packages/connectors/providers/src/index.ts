// The shipped provider list and discovery for shipped and accepted own providers.

import { agyProvider } from "@acharapakha/factory-connectors/runtime-agy";
import { claudeProvider } from "@acharapakha/factory-connectors/runtime-claude";
import { codexProvider } from "@acharapakha/factory-connectors/runtime-codex";
import { loadOwnConnectors } from "@acharapakha/factory-platform/own";
import {
  isProviderConnector,
  type PoolModel,
  type ProviderConnector,
  RuntimeFault,
} from "@acharapakha/factory-ports/worker-runtime";

export const PROVIDERS = [claudeProvider, codexProvider, agyProvider] as const;

const builtInIds = new Set(PROVIDERS.map(({ id }) => id));

export async function loadOwnProviders<Open = unknown>(
  root: string | undefined,
  report: (line: string) => void,
): Promise<ProviderConnector<Open>[]> {
  if (!root) return [];
  const { entries, problems, scanProblem } = await loadOwnConnectors(root, "worker-runtime", builtInIds, (value) =>
    isProviderConnector(value) ? (value as ProviderConnector<Open>) : undefined,
  );
  if (scanProblem) report(scanProblem);
  for (const problem of problems.values()) report(problem);
  return entries;
}

/** The own provider needs only the local program search path and its user's home. */
export function providerSearchEnv({ PATH, HOME }: Readonly<Record<string, string | undefined>>) {
  return { PATH, HOME };
}

export interface FoundProvider {
  readonly id: string;
  readonly title: string;
  readonly program: string;
  readonly models: readonly PoolModel[];
}

/** Asks every installed program once. One that gives no model is left out this time, and `report` gets a line about it. */
export async function findModels({
  env,
  signal,
  report,
  providers = PROVIDERS,
}: {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly signal: AbortSignal;
  readonly report: (line: string) => void;
  readonly providers?: readonly ProviderConnector<unknown>[];
}): Promise<readonly FoundProvider[]> {
  const found = await Promise.all(
    providers.map(async (provider) => {
      const { id, title } = provider;
      try {
        const program = provider.find(builtInIds.has(id) ? env : providerSearchEnv(env));
        if (!program) return [];
        const models = await provider.models(program, signal);
        if (models.length > 0) return [{ id, title, program, models }];
        report(`${title} takes no work: it offers no model that the factory knows.`);
      } catch (error) {
        // Never the text of another error: it could quote the program's answer.
        const code = error instanceof RuntimeFault ? error.reason : "no_answer";
        report(`${title} takes no work: ${code === "login_missing" ? "it isn't signed in" : code}.`);
      }
      return [];
    }),
  );
  return found.flat();
}
