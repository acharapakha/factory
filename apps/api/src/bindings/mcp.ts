import { toolCatalogue, validateActorRef } from "@acharapakha/factory-contracts";
import { gatewayStore, serveGateway } from "@acharapakha/factory-features/gateway/api";
import { openScanner } from "@acharapakha/factory-platform/scan";
import { databaseLogin, openDatabase, StartError } from "./database.ts";

const build = "api";

/**
 * Serves the factory tools of running agents on their own loopback port. Without `FACTORY_MCP_PORT` there is no
 * tool server. With it, every other setting must work, or the process does not start.
 */
export async function startMcp(env: NodeJS.ProcessEnv) {
  const port = env.FACTORY_MCP_PORT;
  if (port === undefined) return undefined;
  if (!/^\d+$/.test(port) || Number(port) > 65535) throw new StartError("Invalid tool server port");
  const principal = { instanceId: env.FACTORY_INSTANCE_ID, actorId: "gateway", kind: "service" };
  if (!validateActorRef(principal)) throw new StartError("Set FACTORY_INSTANCE_ID to the instance of this service");
  const login = await databaseLogin(env);
  const scanner = await openScanner({ binaryPath: env.FACTORY_SCANNER ?? "" });
  if (!scanner.ok) throw new StartError(`The scanner is not available: ${scanner.error.kind}`);
  const { db, close: release } = await openDatabase(login);
  try {
    const store = gatewayStore({ db, principal, servingBuild: build });
    const server = await serveGateway({ ...store, catalogue: toolCatalogue, scanner: scanner.value }, Number(port));
    return {
      url: server.url,
      async close() {
        await server.close();
        await release();
      },
    };
  } catch (error) {
    await release();
    throw error;
  }
}
