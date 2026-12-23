import { toolCatalogue } from "@acharapakha/factory-contracts";
import { gatewayStore, serveGateway } from "@acharapakha/factory-features/gateway/api";
import { openScanner } from "@acharapakha/factory-platform/scan";
import { openDatabase, optionalPort } from "./database.ts";

const build = "api";

/**
 * Serves the factory tools of running agents on their own loopback port. Without `FACTORY_MCP_PORT` there is no
 * tool server. With it, every other setting must work, or the process does not start.
 */
export async function startMcp(env: NodeJS.ProcessEnv) {
  const port = optionalPort(env.FACTORY_MCP_PORT);
  if (port === undefined) return undefined;
  const scanner = await openScanner({ binaryPath: env.FACTORY_SCANNER ?? "" });
  if (!scanner.ok) throw new Error(`The scanner is not available: ${scanner.error.kind}`);
  const { db, principal, close } = await openDatabase(env, 8);
  try {
    const store = gatewayStore({ db, principal, servingBuild: build });
    const server = await serveGateway({ ...store, catalogue: toolCatalogue, scanner: scanner.value }, port);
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
