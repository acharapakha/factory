import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import type { ActorRef, ProjectId } from "@acharapakha/factory-contracts";
import { keepReady, openRepositories, type ProjectContext, readiness } from "@acharapakha/factory-platform-db";

/** Connections of the workflows' activities and of the relay. */
export const CONNECTIONS = 10;
/** The broker keeps one while it asks the code host, so it has its own. */
export const BROKER_CONNECTIONS = 2;

export interface DatabasePlace {
  readonly host: string;
  readonly port: number;
  readonly database: string;
  readonly secretsRoot: string;
}

/** What the owner's choice for a new version means for the work of this process. */
export function updateChoice(dataRoot: string) {
  const read = () => {
    const value: unknown = JSON.parse(readFileSync(join(dataRoot, "new-version.json"), "utf8"));
    return value && typeof value === "object" && "choice" in value && value.choice === "once-idle" ? value : undefined;
  };
  return {
    // Repairs start here, in a different process. Read the API's atomic replacement under the start lock.
    waiting() {
      try {
        return !!read();
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
        throw new Error("Cannot read the factory version choice before starting a repair.");
      }
    },
    /** From here on no agent's turn and no merge may begin. A file that can't be read stops the update, not the work. */
    begun() {
      try {
        const value = read();
        return !!value && "state" in value && (value.state === "due" || value.state === "updating");
      } catch {
        return false;
      }
    },
  };
}

/** Opens the project twice for the worker's identity. `lost` is called when the database stayed away for a minute. */
export async function openDatabase(
  place: DatabasePlace,
  actor: ActorRef,
  projectId: ProjectId,
  dataRoot: string,
  lost: () => void,
) {
  const { secretsRoot, ...address } = place;
  const password = await fileSecretStore({ root: secretsRoot }).get("postgres/factory_app");
  if (!password.ok) throw new Error("The database credential is not available");
  const login = { ...address, password: password.value };
  const ready = readiness("factory_app");
  if (!(await ready.selfCheck(login))) throw new Error("The database is not ready. Run the migrations first");
  const update = updateChoice(dataRoot);
  const stores = [CONNECTIONS, BROKER_CONNECTIONS].map((max) =>
    openRepositories({ ...login, max, ready }, update.waiting, update.begun),
  );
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
    return { context: await open(main), brokerContext: await open(broker), close };
  } catch (error) {
    await close();
    throw error;
  }
}
