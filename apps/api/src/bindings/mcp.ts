import { toolCatalogue } from "@acharapakha/factory-contracts";
import { gatewayStore, serveGateway } from "@acharapakha/factory-features/gateway/api";
import { databaseLogin, gateway, openDatabase, optionalPort } from "./database.ts";
import { type Checks, openChecks } from "./scan.ts";

const build = "api";

/**
 * Serves the factory tools of running agents on their own loopback port. Without `FACTORY_MCP_PORT` there is no
 * tool server. With it, every other setting must work, or the process does not start.
 */
export async function startMcp(env: NodeJS.ProcessEnv, shared: Checks | undefined) {
  const port = optionalPort(env, "FACTORY_MCP_PORT");
  if (port === undefined) return undefined;
  const principal = gateway(env);
  const login = await databaseLogin(env);
  const checks = shared ?? (await openChecks(env, login.password));
  const { db, close } = await openDatabase(login, 8);
  try {
    const store = gatewayStore({ db, principal, servingBuild: build });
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
