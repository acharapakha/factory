import { basename, dirname } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { toolCatalogue } from "@acharapakha/factory-contracts";
import { gatewayStore, serveGateway } from "@acharapakha/factory-features/gateway/api";
import { openScanner } from "@acharapakha/factory-platform/scan";
import { databaseLogin, gateway, openDatabase, optionalPort, StartError } from "./database.ts";

const build = "api";

/** What no tool call may store or show: the runner's key and the address of the Claude account. */
export async function protectedValues(env: NodeJS.ProcessEnv): Promise<string[]> {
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

/**
 * Serves the factory tools of running agents on their own loopback port. Without `FACTORY_MCP_PORT` there is no
 * tool server. With it, every other setting must work, or the process does not start.
 */
export async function startMcp(env: NodeJS.ProcessEnv) {
  const port = optionalPort(env, "FACTORY_MCP_PORT");
  if (port === undefined) return undefined;
  const principal = gateway(env);
  const login = await databaseLogin(env);
  const scanner = await openScanner({ binaryPath: env.FACTORY_SCANNER ?? "" });
  if (!scanner.ok) throw new StartError(`The scanner is not available: ${scanner.error.kind}`);
  const values = await protectedValues(env);
  const { db, close } = await openDatabase(login, 8);
  try {
    const store = gatewayStore({ db, principal, servingBuild: build });
    const checks = { scanner: scanner.value, protectedValues: values };
    const server = await serveGateway({ ...store, ...checks, catalogue: toolCatalogue }, port);
    return {
      url: server.url,
      async close() {
        await server.close();
        await close();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
