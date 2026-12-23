import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { validateActorRef } from "@acharapakha/factory-contracts";
import { openRepositories, readiness } from "@acharapakha/factory-platform-db";

/** Why the process can't start. The message names a setting and never its value. */
export class StartError extends Error {}

/** The port of an optional address, or `undefined` when its setting is absent. */
export function optionalPort(env: NodeJS.ProcessEnv, name: string) {
  const value = env[name];
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) > 65535) throw new StartError(`${name} is not a port`);
  return Number(value);
}

/** The identity that opens a project for the agents' tools and for the runner. */
export function gateway(env: NodeJS.ProcessEnv) {
  const principal = { instanceId: env.FACTORY_INSTANCE_ID, actorId: "gateway", kind: "service" };
  if (!validateActorRef(principal)) throw new StartError("Set FACTORY_INSTANCE_ID to the instance of this service");
  return principal;
}

/** The login for the database that `PGHOST`, `PGPORT` and `PGDATABASE` name. */
export async function databaseLogin(env: NodeJS.ProcessEnv) {
  const password = await fileSecretStore({ root: env.FACTORY_SECRETS_ROOT ?? "" }).get("postgres/factory_app");
  if (!password.ok) throw new StartError("The database credential is not available");
  return {
    host: env.PGHOST ?? "",
    database: env.PGDATABASE ?? "",
    port: Number(env.PGPORT ?? 5432),
    password: password.value,
  };
}

/** Opens the database for one address of the service. It refuses while the schema is old or nobody answers. */
export async function openDatabase(login: Awaited<ReturnType<typeof databaseLogin>>, max: number) {
  const ready = readiness("factory_app");
  if (!(await ready.selfCheck(login))) throw new StartError("The database is not ready");
  const db = openRepositories({ ...login, max, ready });
  // The gate closes when its connection drops, and calls are refused. Open it again once the database is back.
  const recheck = setInterval(() => {
    if (!ready.open) ready.selfCheck(login).catch(() => {});
  }, 5000).unref();
  return {
    db,
    async close() {
      clearInterval(recheck);
      await Promise.all([ready.close(), db.close()]);
    },
  };
}
