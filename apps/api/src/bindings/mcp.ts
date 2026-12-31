import { isAbsolute } from "node:path";
import { toolCatalogue } from "@acharapakha/factory-contracts";
import { gatewayStore, serveGateway } from "@acharapakha/factory-features/gateway/api";
import { runOwnTool } from "@acharapakha/factory-platform/own";
import { databaseLogin, gateway, openDatabase, optionalPort, POOLS, StartError } from "./database.ts";
import { type Checks, openChecks } from "./scan.ts";

const build = "api";

/**
 * Serves the factory tools of running agents on their own loopback port. Without `FACTORY_MCP_PORT` there is no
 * tool server. With it, every other setting must work, or the process does not start.
 */
export async function startMcp(env: NodeJS.ProcessEnv, shared: Checks | undefined) {
  const port = optionalPort(env, "FACTORY_MCP_PORT");
  if (port === undefined) return undefined;
  const ownRoot = env.FACTORY_OWN_ROOT?.trim();
  if (ownRoot && !isAbsolute(ownRoot)) throw new StartError("FACTORY_OWN_ROOT must be an absolute path");
  const principal = gateway(env);
  const login = await databaseLogin(env);
  const checks = shared ?? (await openChecks(env, login.password));
  const { db, close } = await openDatabase(login, POOLS.tools);
  try {
    const store = gatewayStore({ db, principal, servingBuild: build });
    const server = await serveGateway(
      {
        ...store,
        ...checks,
        catalogue: toolCatalogue,
        handlers: {
          ...store.handlers,
          own_tool: (_run, input, signal) =>
            ownRoot ? runOwnTool(ownRoot, input, signal) : Promise.resolve({ ok: false, error: "unaccepted" }),
        },
      },
      port,
    );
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
