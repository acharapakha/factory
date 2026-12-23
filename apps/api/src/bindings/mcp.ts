import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { toolCatalogue, validateActorRef } from "@acharapakha/factory-contracts";
import { gatewayStore, serveGateway } from "@acharapakha/factory-features/gateway/api";
import { openScanner } from "@acharapakha/factory-platform/scan";
import { openRepositories, readiness } from "@acharapakha/factory-platform-db";

const build = "api";

/**
 * Serves the factory tools of running agents on their own loopback port. Without `FACTORY_MCP_PORT` there is no
 * tool server. With it, every other setting must work, or the process does not start.
 */
export async function startMcp(env: NodeJS.ProcessEnv) {
  const port = env.FACTORY_MCP_PORT;
  if (port === undefined) return undefined;
  if (!/^\d+$/.test(port) || Number(port) > 65535) throw new Error("Invalid tool server port");
  const principal = { instanceId: env.FACTORY_INSTANCE_ID, actorId: "gateway", kind: "service" };
  if (!validateActorRef(principal)) throw new Error("Set FACTORY_INSTANCE_ID to the instance of this service");
  const password = await fileSecretStore({ root: env.FACTORY_SECRETS_ROOT ?? "" }).get("postgres/factory_app");
  if (!password.ok) throw new Error("The database credential is not available");
  const scanner = await openScanner({ binaryPath: env.FACTORY_SCANNER ?? "" });
  if (!scanner.ok) throw new Error(`The scanner is not available: ${scanner.error.kind}`);
  const login = {
    host: env.PGHOST ?? "",
    database: env.PGDATABASE ?? "",
    port: Number(env.PGPORT ?? 5432),
    password: password.value,
  };
  const ready = readiness("factory_app");
  if (!(await ready.selfCheck(login))) throw new Error("The database is not ready");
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
