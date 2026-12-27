import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { formats, validateProjectId, validateSettingsKey } from "@acharapakha/factory-contracts";
import { abandonSetup, claimsOf, readProjectSetting } from "@acharapakha/factory-features/projects/api";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import { ProvisionError, readiness } from "@acharapakha/factory-platform-db";
import { openDirectory } from "@acharapakha/factory-platform-db/provision";
import { databaseLogin, openDatabase } from "./database.ts";

/**
 * Every message is fixed text, a setting's name or a line number. Nothing quotes a file, a login or a driver.
 * An open ticket is named by its ID.
 */
export class SetupProblem extends Error {}

export type Env = Readonly<Record<string, string | undefined>>;

export function setting(env: Env, name: string, fallback?: string): string {
  const value = env[name]?.trim() || fallback;
  if (!value) throw new SetupProblem(`Set ${name}.`);
  return value;
}

/** The person at this terminal, by the same login their clients use. */
export async function ownerLogin(env: Env) {
  const token = setting(env, "FACTORY_TOKEN");
  const logins = deviceLogins(env.FACTORY_LOGIN_ROOT ?? "", fileSecretStore);
  const login = await logins.clientAuth(token).authenticate();
  if (!login.ok) {
    // Throws when the folder or the store is the reason, or nobody has logged in yet.
    await logins.list();
    throw new SetupProblem("FACTORY_TOKEN is no valid login. Create one with: login create <device>");
  }
  const { actor, verifiedOwnerChannel, origin } = login.value;
  if (actor.kind !== "human" || !verifiedOwnerChannel || origin !== "human" || actor.via || actor.onBehalfOf)
    throw new SetupProblem("Only the owner's own login can run this command, not a delegated one.");
  return login.value;
}

export async function openProjectDatabase(env: Env, closing: AsyncDisposableStack) {
  const secrets = fileSecretStore({ root: setting(env, "FACTORY_SECRETS_ROOT") });
  const database = async (role: "factory_app" | "factory_migrator") => {
    const password = await secrets.get(`postgres/${role}`);
    if (!password.ok) throw new SetupProblem(`FACTORY_SECRETS_ROOT holds no usable postgres/${role}.`);
    return {
      host: setting(env, "PGHOST"),
      port: Number(setting(env, "PGPORT", "5432")),
      database: setting(env, "PGDATABASE"),
      password: password.value,
    };
  };
  const service = await database("factory_app");
  const operator = await database("factory_migrator");
  const ready = readiness("factory_app");
  closing.defer(() => ready.close().catch(() => {}));
  if (!(await ready.selfCheck(service)))
    throw new SetupProblem("The database isn't reachable, or its schema isn't current. Run the migrations first.");
  const directory = openDirectory({ ...operator, max: 1, ready });
  closing.defer(() => directory.close().catch(() => {}));
  return { directory, service: { ...service, max: 1, ready } };
}

export class WorkOpen extends SetupProblem {}

export async function projectOperator(verb: "inventory" | "idle", env: Env, ticketOf?: string): Promise<string> {
  if (ticketOf !== undefined && !(validateProjectId(ticketOf) && formats.uuid(ticketOf)))
    throw new SetupProblem("Use: project inventory [project ID]");
  const owner = await ownerLogin(env);
  await using closing = new AsyncDisposableStack();
  const { directory } = await openProjectDatabase(env, closing);
  const result = await directory.inventory(owner, ticketOf).catch((error: unknown) => {
    if (error instanceof ProvisionError) throw error;
    throw new SetupProblem("Could not check every project. Check the database and try again.");
  });
  if (verb === "inventory") {
    const projects = result.projects.map(({ setup, ...project }) => ({
      ...project,
      ...(setup && { claims: claimsOf(setup) }),
    }));
    return JSON.stringify({ ...result, projects });
  }

  // The directory also checks evaluations, which don't appear in the list of standard projects.
  const warning = "This check closes nothing. Close admission separately before relying on the result.";
  if (!result.idle) throw new WorkOpen(`Work is still open (${result.openKinds.join(", ")}). ${warning}`);
  return `The factory was idle at the time of the check. ${warning}`;
}

/** For the launcher, when an interrupted setup can't be finished any more. */
export async function abandonProject(projectId: string, env: Env): Promise<string> {
  if (!validateProjectId(projectId)) throw new SetupProblem("Use: project abandon <project ID>");
  const { actor: owner } = await ownerLogin(env);
  const instanceId = setting(env, "FACTORY_INSTANCE_ID");
  await using closing = new AsyncDisposableStack();
  const { directory } = await openProjectDatabase(env, closing);
  await abandonSetup({ projectId, owner, instanceId }, directory);
  return `The setup of project ${projectId} is over.`;
}

export async function installedDefaults(env: Env) {
  const image = env.FACTORY_SANDBOX_IMAGE?.trim();
  const dataRoot = env.FACTORY_DATA_ROOT?.trim();
  if (!image || !dataRoot) return;
  const packs = await loadPacks().catch(() => undefined);
  if (packs) return { image, dataRoot, pack: { common: packs.common, presets: packs.presets } };
}

export async function projectSettings(args: readonly string[], env: Env): Promise<string> {
  const [verb, projectId, key] = args;
  if (args.length !== 3 || (verb !== "explain" && verb !== "history") || !projectId || !validateSettingsKey(key))
    throw new SetupProblem(`Use ${settingsUsage}`);

  const owner = await ownerLogin(env);
  await using closing = new AsyncDisposableStack();
  const { db, close } = await openDatabase(await databaseLogin(env), 1);
  closing.defer(() => close().catch(() => {}));
  const result = await readProjectSetting(
    db,
    owner,
    projectId,
    key,
    verb === "history" ? { verb } : { verb, defaults: await installedDefaults(env) },
  ).catch((error: unknown) => {
    if (error instanceof ProvisionError) throw error;
    throw new SetupProblem("Could not read the project's settings. Check the database and try again.");
  });
  return JSON.stringify(result, null, 2);
}

export const settingsUsage =
  "project settings explain|history <project UUID> <settings key> or project settings add <project UUID> policy.protected_paths <path> [--command-id <id>].";
