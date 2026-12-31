import { isAbsolute } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { validateActorRef } from "@acharapakha/factory-contracts";
import { keepReady, openRepositories, readiness } from "@acharapakha/factory-platform-db";

/** Connections of each of the API's pools. Each address also keeps one that checks readiness. */
export const POOLS = { items: 8, tools: 8, runner: 8, observations: 2 } as const;

/** Why the process can't start. The message may name a setting or a validated project ID. */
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

export function secretsRoot(env: NodeJS.ProcessEnv) {
  const root = env.FACTORY_SECRETS_ROOT ?? "";
  if (!isAbsolute(root)) throw new StartError("FACTORY_SECRETS_ROOT must be an absolute folder");
  return root;
}

/** The login for the database that `PGHOST`, `PGPORT` and `PGDATABASE` name. */
export async function databaseLogin(env: NodeJS.ProcessEnv) {
  const password = await fileSecretStore({ root: secretsRoot(env) }).get("postgres/factory_app");
  if (!password.ok)
    throw new StartError("The database credential is not available in FACTORY_SECRETS_ROOT/postgres/factory_app");
  return {
    host: env.PGHOST ?? "",
    database: env.PGDATABASE ?? "",
    port: Number(env.PGPORT ?? 5432),
    password: password.value,
  };
}

/** Opens the database for one address of the service. It refuses while the schema is old or nobody answers. */
export async function openDatabase(
  login: Awaited<ReturnType<typeof databaseLogin>>,
  max: number,
  updateWaiting?: () => boolean,
) {
  const ready = readiness("factory_app");
  if (!(await ready.selfCheck(login)))
    throw new StartError("The database at PGHOST, PGPORT and PGDATABASE is not ready");
  const db = openRepositories({ ...login, max, ready }, updateWaiting);
  const stop = keepReady(ready, login, () => {
    process.stderr.write("API stopped. The database did not come back\n");
    process.exit(1);
  });
  return {
    db,
    ready,
    async close() {
      stop();
      await Promise.all([ready.close(), db.close()]);
    },
  };
}
