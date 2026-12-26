import { basename, dirname } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { operations } from "@acharapakha/factory-contracts/operations";
import { scanJson } from "@acharapakha/factory-features/gateway/api";
import { openScanner } from "@acharapakha/factory-platform/scan";
import { StartError } from "./database.ts";
import { type Binding, OperationProblem } from "./http.ts";

/** What no command or tool call may store or show: the runner's key and the address of the Claude account. */
async function protectedValues(env: NodeJS.ProcessEnv): Promise<string[]> {
  const file = env.FACTORY_ACCOUNT_FILE ?? "";
  const places = [
    [env.FACTORY_SECRETS_ROOT ?? "", "runner/key", "The runner's key is not available"],
    [dirname(file), basename(file), "The address of the account in FACTORY_ACCOUNT_FILE is not available"],
  ] as const;
  const values: string[] = [];
  for (const [root, name, missing] of places) {
    const found = await fileSecretStore({ root }).get(name);
    if (!found.ok) throw new StartError(missing);
    values.push(new TextDecoder().decode(found.value.reveal()).trimEnd());
  }
  return values;
}

export async function openChecks(env: NodeJS.ProcessEnv) {
  const scanner = await openScanner({ binaryPath: env.FACTORY_SCANNER ?? "" });
  if (!scanner.ok) throw new StartError(`The scanner is not available: ${scanner.error.kind}`);
  return { scanner: scanner.value, protectedValues: await protectedValues(env) };
}

export type Checks = Awaited<ReturnType<typeof openChecks>>;

/** Check the whole decoded command before the handler can store even a declined receipt. */
export function checkCommands(bindings: readonly Binding[], checks: Checks): Binding[] {
  return bindings.map(([name, handle]): Binding => {
    const operation = operations.find(({ operationId }) => operationId === name);
    if (operation?.input?.kind !== "command") return [name, handle];
    return [
      name,
      async (caller, input, params, stepUp) => {
        if ((await scanJson(input, checks)) !== "clean") throw new OperationProblem("invalid_request");
        return handle(caller, input, params, stepUp);
      },
    ];
  });
}
