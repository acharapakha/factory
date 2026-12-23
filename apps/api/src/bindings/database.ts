import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { validateActorRef } from "@acharapakha/factory-contracts";
import { openRepositories, readiness } from "@acharapakha/factory-platform-db";

/** The port of an optional address, or `undefined` when its setting is absent. */
export function optionalPort(value: string | undefined) {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) > 65535) throw new Error("Invalid port");
  return Number(value);
}

/** Opens the database for one address of the service. It refuses when a setting is missing or the schema is old. */
export async function openDatabase(env: NodeJS.ProcessEnv, max: number) {
  const principal = { instanceId: env.FACTORY_INSTANCE_ID, actorId: "gateway", kind: "service" };
  if (!validateActorRef(principal)) throw new Error("Set FACTORY_INSTANCE_ID to the instance of this service");
  const password = await fileSecretStore({ root: env.FACTORY_SECRETS_ROOT ?? "" }).get("postgres/factory_app");
  if (!password.ok) throw new Error("The database credential is not available");
  const login = {
    host: env.PGHOST ?? "",
    database: env.PGDATABASE ?? "",
    port: Number(env.PGPORT ?? 5432),
    password: password.value,
  };
  const ready = readiness("factory_app");
  if (!(await ready.selfCheck(login))) throw new Error("The database is not ready");
  const db = openRepositories({ ...login, max, ready });
  // The gate closes when its connection drops, and calls are refused. Open it again once the database is back.
  const recheck = setInterval(() => {
    if (!ready.open) ready.selfCheck(login).catch(() => {});
  }, 5000).unref();
  return {
    db,
    principal,
    async close() {
      clearInterval(recheck);
      await Promise.all([ready.close(), db.close()]);
    },
  };
}
