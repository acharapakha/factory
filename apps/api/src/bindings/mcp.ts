import { toolCatalogue } from "@acharapakha/factory-contracts";
import { gatewayStore, serveGateway } from "@acharapakha/factory-features/gateway/api";
import { databaseLogin, gateway, openDatabase, optionalPort } from "./database.ts";
import type { Checks } from "./scan.ts";

const build = "api";

export async function mcpSettings(env: NodeJS.ProcessEnv) {
  const port = optionalPort(env, "FACTORY_MCP_PORT");
  if (port === undefined) return undefined;
  return { port, principal: gateway(env), login: await databaseLogin(env) };
}

/** Serves the factory tools only when input and output checks are available. */
export async function startMcp(
  { port, principal, login }: NonNullable<Awaited<ReturnType<typeof mcpSettings>>>,
  checks: Checks,
) {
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
