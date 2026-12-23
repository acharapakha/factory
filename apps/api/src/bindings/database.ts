import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { openRepositories, readiness } from "@acharapakha/factory-platform-db";

/** Why the service can't start. The message names a setting and never its value. */
export class StartError extends Error {}

/** The migrated database that `PGHOST`, `PGPORT` and `PGDATABASE` name, with the service's own credential. */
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

/** Opens the database, or throws when it can't be used. */
export async function openDatabase(login: Awaited<ReturnType<typeof databaseLogin>>) {
  const ready = readiness("factory_app");
  if (!(await ready.selfCheck(login))) throw new StartError("The database is not ready");
  const db = openRepositories({ ...login, max: 8, ready });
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
