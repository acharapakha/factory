import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import type { ActorRef, ProjectId } from "@acharapakha/factory-contracts";
import { keepReady, openRepositories, type ProjectContext, readiness } from "@acharapakha/factory-platform-db";

/** Connections of the workflows' activities and of the relay. */
const CONNECTIONS = 10;
/** The broker keeps one while it asks the code host, so it has its own. */
const BROKER_CONNECTIONS = 2;

export interface DatabasePlace {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly secretsRoot: string;
}

/** Opens the project twice for the worker's identity. `lost` is called when the database stayed away for a minute. */
export async function openDatabase(place: DatabasePlace, actor: ActorRef, projectId: ProjectId, lost: () => void) {
  const { secretsRoot, ...address } = place;
  const password = await fileSecretStore({ root: secretsRoot }).get("postgres/factory_app");
  if (!password.ok) throw new Error("The database credential is not available");
  const login = { ...address, password: password.value };
  const ready = readiness("factory_app");
  if (!(await ready.selfCheck(login))) throw new Error("The database is not ready. Run the migrations first");
  const stores = [CONNECTIONS, BROKER_CONNECTIONS].map((max) => openRepositories({ ...login, max, ready }));
  const stop = keepReady(ready, login, lost);
  const close = async () => {
    stop();
    await Promise.allSettled([ready.close(), ...stores.map((store) => store.close())]);
  };
  const open = async (store: (typeof stores)[number] | undefined): Promise<ProjectContext> => {
    const scope = await store?.resolveScope(actor, projectId);
    if (!scope?.ok) throw new Error(`The worker may not open project ${projectId}. Set the project up first`);
    return scope.value;
  };
  try {
    const [main, broker] = stores;
    return { context: await open(main), brokerContext: await open(broker), password: login.password, close };
  } catch (error) {
    await close();
    throw error;
  }
}
