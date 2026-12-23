import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { toolCatalogue, validateActorRef } from "@acharapakha/factory-contracts";
import { gatewayStore, serveGateway } from "@acharapakha/factory-features/gateway/api";
import { openScanner } from "@acharapakha/factory-platform/scan";
import { openRepositories, readiness } from "@acharapakha/factory-platform-db";

const build = "api";

/** The message names a setting and never its value. */
export class ToolServerError extends Error {}

/**
 * Serves the factory tools of running agents on their own loopback port. Without `FACTORY_MCP_PORT` there is no
 * tool server. With it, every other setting must work, or the process does not start.
 */
export async function startMcp(env: NodeJS.ProcessEnv) {
  const port = env.FACTORY_MCP_PORT;
  if (port === undefined) return undefined;
  if (!/^\d+$/.test(port) || Number(port) > 65535) throw new ToolServerError("Invalid tool server port");
  const principal = { instanceId: env.FACTORY_INSTANCE_ID, actorId: "gateway", kind: "service" };
  if (!validateActorRef(principal))
    throw new ToolServerError("Set FACTORY_INSTANCE_ID to the instance of this service");
  const password = await fileSecretStore({ root: env.FACTORY_SECRETS_ROOT ?? "" }).get("postgres/factory_app");
  if (!password.ok) throw new ToolServerError("The database credential is not available");
  const scanner = await openScanner({ binaryPath: env.FACTORY_SCANNER ?? "" });
  if (!scanner.ok) throw new ToolServerError(`The scanner is not available: ${scanner.error.kind}`);
  const login = {
    host: env.PGHOST ?? "",
    database: env.PGDATABASE ?? "",
    port: Number(env.PGPORT ?? 5432),
    password: password.value,
  };
  const ready = readiness("factory_app");
  if (!(await ready.selfCheck(login))) throw new ToolServerError("The database is not ready");
  const db = openRepositories({ ...login, max: 8, ready });
  // The gate closes when its connection drops, and calls are refused. Open it again once the database is back.
  const recheck = setInterval(() => {
    if (!ready.open) ready.selfCheck(login).catch(() => {});
  }, 5000).unref();
  const release = async () => {
    clearInterval(recheck);
    await Promise.all([ready.close(), db.close()]);
  };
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
