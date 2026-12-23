import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { openRepositories, readiness } from "@acharapakha/factory-platform-db";

/** Opens the migrated database that `PGHOST`, `PGPORT` and `PGDATABASE` name, or throws when it can't be used. */
export async function openDatabase(env: NodeJS.ProcessEnv) {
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
