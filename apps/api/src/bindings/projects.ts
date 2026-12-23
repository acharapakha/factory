import { lstat, mkdir, readFile, realpath } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { githubCodeHost } from "@acharapakha/factory-connectors/github";
import { claudeRuntime } from "@acharapakha/factory-connectors/runtime-claude";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import {
  type ActorRef,
  type Digest,
  validateCommonPackDefaults,
  validateDigest,
  validateId,
  validatePolicyPreset,
  validateRoleDefinition,
  validateToolCatalogueEntry,
  validateWorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes } from "@acharapakha/factory-contracts/digest";
import {
  parseProjectFile,
  repositoryPath,
  SERVED_TOOLS,
  type SetupHost,
  SetupRefused,
  SetupStepFailed,
  setUpProject,
} from "@acharapakha/factory-features/projects/api";
import { WORKSPACE_TOOL_NAMES } from "@acharapakha/factory-features/session/activities/host";
import { ensureProjectNamespace } from "@acharapakha/factory-platform/temporal";
import { ProvisionError, readiness } from "@acharapakha/factory-platform-db";
import { openDirectory, openSetupRepositories } from "@acharapakha/factory-platform-db/provision";
import type { CodeHostRepo } from "@acharapakha/factory-ports/code-host";
import { Connection } from "@temporalio/client";
import { parse } from "yaml";
import { clientAuth } from "./logins.ts";

const MAX_FILE = 64 * 1024;
const root = new URL("../../../../", import.meta.url);

/** Every message is fixed text, a setting's name or a line number. Nothing quotes a file, a login or a driver. */
class SetupProblem extends Error {}

type Env = Readonly<Record<string, string | undefined>>;

function setting(env: Env, name: string, fallback?: string): string {
  const value = env[name]?.trim() || fallback;
  if (!value) throw new SetupProblem(`Set ${name}.`);
  return value;
}

async function shipped<T>(path: string, valid: (value: unknown) => value is T): Promise<T> {
  const value: unknown = parse(await readFile(new URL(path, root), "utf8"));
  if (!valid(value)) throw new SetupProblem("The factory's own files are damaged.");
  return value;
}

type Pack = {
  packId: string;
  version: string;
  contents: Partial<Record<"roles" | "policyPresets" | "workTypes", string[]>>;
};
const isPack = (value: unknown): value is Pack =>
  typeof value === "object" && value !== null && "packId" in value && "version" in value && "contents" in value;
const isCatalogue = (value: unknown): value is { tools: unknown[] } =>
  typeof value === "object" && value !== null && "tools" in value && Array.isArray(value.tools);

async function loadPacks() {
  const load = async (name: string) => {
    const folder = `packages/packs/${name}/`;
    const { packId, version, contents } = await shipped(`${folder}pack.yaml`, isPack);
    const all = <T>(paths: string[] | undefined, valid: (value: unknown) => value is T) =>
      Promise.all((paths ?? []).map((path) => shipped(`${folder}${path}`, valid)));
    const files = ["pack.yaml", ...Object.values(contents).flat()].sort();
    const digests = files.map(async (path) => [path, digestBytes(await readFile(new URL(`${folder}${path}`, root)))]);
    return {
      shipped: { packId, version, digest: digest(await Promise.all(digests)) },
      roles: await all(contents.roles, validateRoleDefinition),
      presets: await all(contents.policyPresets, validatePolicyPreset),
      workTypes: await all(contents.workTypes, validateWorkTypePackEntry),
    };
  };
  const packs = [await load("pack-core"), await load("pack-ticket")];
  const { tools } = await shipped("packages/contracts/documents/mcp-catalogue.v1.json", isCatalogue);
  return {
    common: await shipped("packages/packs/pack-core/defaults/common.yaml", validateCommonPackDefaults),
    presets: packs.flatMap(({ presets }) => presets),
    shippedPacks: packs.map((pack) => pack.shipped),
    roles: packs.flatMap(({ roles }) => roles),
    workTypes: packs.flatMap(({ workTypes }) => workTypes),
    catalogue: tools.filter(validateToolCatalogueEntry),
  };
}

async function readProjectFile(path: string): Promise<string> {
  try {
    const text = await readFile(path);
    if (text.length <= MAX_FILE) return new TextDecoder("utf-8", { fatal: true }).decode(text);
  } catch {
    throw new SetupProblem("Can't read the project file as UTF-8 text.");
  }
  throw new SetupProblem("The project file is larger than 64 KiB.");
}

/** Runs keep their files and clones here, so nobody else may enter it. */
async function dataRoot(env: Env): Promise<string> {
  const path = setting(env, "FACTORY_DATA_ROOT");
  const found = isAbsolute(path) ? await lstat(path).catch(() => undefined) : undefined;
  if (
    !found?.isDirectory() ||
    (found.mode & 0o077) !== 0 ||
    found.uid !== process.getuid?.() ||
    (await realpath(path)) !== path
  )
    throw new SetupProblem("FACTORY_DATA_ROOT must be an absolute folder of this user with mode 0700, without links.");
  return path;
}

/** The person at this terminal, by the same login their clients use. */
async function ownerLogin(env: Env): Promise<ActorRef> {
  const token = setting(env, "FACTORY_TOKEN");
  const login = await clientAuth(token).authenticate();
  if (!login.ok) throw new SetupProblem("FACTORY_TOKEN is no valid login. Create one with: login create <device>");
  const { actor, verifiedOwnerChannel, origin } = login.value;
  if (actor.kind !== "human" || !verifiedOwnerChannel || origin !== "human" || actor.via || actor.onBehalfOf)
    throw new SetupProblem("Only the owner's own login can set up a project, not a delegated one.");
  return actor;
}

/** GitHub through the installed `gh`: `github:gh:<hostname>:<account>`, with repositories as `<owner>:<name>`. */
function githubRepo(host: string, external: string): { hostname: string; account: string; repo: CodeHostRepo } {
  const [, hostname, account] = /^github:gh:([^:]+):([^:]+)$/.exec(host) ?? [];
  const [, owner, name] = /^([^:]+):([^:]+)$/.exec(external) ?? [];
  if (!hostname || !account || !owner || !name)
    throw new SetupProblem(
      "A repository needs codeHostInstanceId github:gh:<hostname>:<account> and externalRepoId <owner>:<name>.",
    );
  return { hostname, account, repo: { owner, name } };
}

async function copyFromGitHub(
  { hostname, account, repo }: ReturnType<typeof githubRepo>,
  branch: string,
  path: string,
) {
  const host = githubCodeHost({ gh: { hostname, account, allowedRepos: [repo] } });
  try {
    const copied = await host.mirrorRepository({ repo, branch, path });
    if (!copied.ok) throw new Error(copied.error.kind);
  } finally {
    await host.dispose();
  }
}

async function claudeFacts(program: string, profile: { model: string; effort: string }) {
  const tools = [
    ...SERVED_TOOLS.map((name) => `mcp__factory__${name}`),
    ...WORKSPACE_TOOL_NAMES.map((name) => `mcp__sandbox__${name}`),
  ];
  // Only its version is asked for. No session starts here, so no run token is ever needed.
  const runToken = () => Promise.reject(new Error("No session starts during setup"));
  const { adapterVersion, configDigest, cliVersion, cliDigest } = await claudeRuntime({
    program,
    profile,
    tools,
    checkFolder: "/nonexistent",
    runToken,
  }).pins();
  return { adapterVersion, configDigest, cliVersion, cliDigest };
}

function imageDigest(image: string): Digest {
  const digest = image.slice(image.lastIndexOf("@") + 1);
  if (!image.includes("@") || !validateDigest(digest))
    throw new SetupProblem("FACTORY_SANDBOX_IMAGE must name the image by digest: <name>@sha256:<digest>.");
  return digest;
}

async function ensureNamespace(address: string, projectId: string) {
  const connection = await Connection.connect({ address, connectTimeout: "10s" });
  try {
    await ensureProjectNamespace(connection, projectId);
  } finally {
    await connection.close();
  }
}

/** The outside world of the command. A test replaces the parts it can't reach. */
export interface Outside {
  namespace: typeof ensureNamespace;
  copy: typeof copyFromGitHub;
}

async function setUp(file: string, env: Env, { namespace, copy }: Outside): Promise<string> {
  const text = await readProjectFile(file);
  const owner = await ownerLogin(env);
  const folder = await dataRoot(env);
  const image = setting(env, "FACTORY_SANDBOX_IMAGE");
  const sandboxImageDigest = imageDigest(image);
  const program = setting(env, "FACTORY_CLAUDE_PROGRAM");
  const model = { model: setting(env, "FACTORY_CLAUDE_MODEL"), effort: setting(env, "FACTORY_CLAUDE_EFFORT") };
  const machineId = setting(env, "FACTORY_HOST_ID");
  if (!validateId(machineId)) throw new SetupProblem("FACTORY_HOST_ID must be a valid host identifier.");
  const instanceId = setting(env, "FACTORY_INSTANCE_ID");
  if (!validateId(instanceId)) throw new SetupProblem("FACTORY_INSTANCE_ID must be a valid identifier.");
  const workflowBuild = setting(env, "FACTORY_WORKFLOW_BUILD");
  if (!/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,63}$/.test(workflowBuild))
    throw new SetupProblem("FACTORY_WORKFLOW_BUILD must be a version of letters, digits, dots, plus, hyphens.");
  const { catalogue, presets, shippedPacks, ...packs } = await loadPacks();
  const defaults = {
    host: {
      providers: {
        claude: { adapter: "claude", image },
        codex: { adapter: "disabled", image: "disabled" },
        agy: { adapter: "disabled", image: "disabled" },
      },
      capabilities: [],
      artifactsRoot: join(folder, "artifacts"),
      // No local model decides anything yet. The settings need a value all the same.
      localDecisionEndpoint: setting(env, "FACTORY_DECISION_ENDPOINT", "http://127.0.0.1:11434"),
      localDecisionModel: setting(env, "FACTORY_DECISION_MODEL", "none"),
    },
    pack: { common: packs.common, presets },
  };
  const parsed = parseProjectFile(text, defaults);
  if (!parsed.ok) {
    const { code, line } = parsed.error;
    throw new SetupProblem(`Project file, line ${line}: ${code === "project_secrets" ? projectSecrets : code}`);
  }
  const project = parsed.value;
  for (const repo of project.configuration.repos) githubRepo(repo.codeHostInstanceId, repo.externalRepoId);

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
  const closing: (() => Promise<unknown>)[] = [async () => ready.close()];
  try {
    if (!(await ready.selfCheck(service)))
      throw new SetupProblem("The database isn't reachable, or its schema isn't current. Run the migrations first.");
    const directory = openDirectory({ ...operator, max: 1, ready });
    closing.push(directory.close);
    const repositories = openSetupRepositories({ ...service, max: 1, ready });
    closing.push(repositories.close);
    const host: SetupHost = {
      directory,
      repositories,
      ensureNamespace: (projectId) => namespace(setting(env, "TEMPORAL_ADDRESS", "127.0.0.1:7233"), projectId),
      async ensureFolders(projectId) {
        for (const path of [join(folder, "artifacts"), join(folder, "sources", projectId)])
          await mkdir(path, { recursive: true, mode: 0o700 });
      },
      copyRepository: (projectId, repo) =>
        copy(
          githubRepo(repo.codeHostInstanceId, repo.externalRepoId),
          repo.baseRef,
          repositoryPath(folder, projectId, repo.repoId),
        ),
      runtimeFacts: async () => ({
        ...(await claudeFacts(program, model)),
        sandboxImageDigest,
        workflowBuild,
        packs: shippedPacks,
      }),
      now: () => new Date().toISOString(),
    };
    await setUpProject({ project, owner, instanceId, machineId, model, defaults, packs, catalogue }, host);
    return project.projectId;
  } finally {
    for (const close of closing.reverse()) await close().catch(() => {});
  }
}

const projectSecrets =
  "configuration.connectors names a secret-store. The agent's container can't get project secrets yet, so remove it.";
const refusals: Record<SetupRefused["code"], string> = {
  owner_proof: "This setting loosens a protection and needs the owner's proof. Setup doesn't support that yet.",
  unknown_work_type: "No shipped pack has this work type.",
  needs_validator: "This work type needs a validator, and runs of one aren't supported yet.",
  repository_ids: "Two repository IDs differ only in upper and lower case.",
  model_profile: "The profile ID or FACTORY_CLAUDE_MODEL or FACTORY_CLAUDE_EFFORT isn't valid.",
};
const provisions: Record<ProvisionError["code"], string> = {
  invalid: "The project or its identities aren't valid.",
  busy: "Another project setup is running. Wait until it ends.",
  lock_lost: "Setup lost its lock with the database connection and stopped. Run the same command again.",
  not_owner: "This installation or project belongs to another login. Use the login of its owner.",
  identity_closed: "Access of the owner or a service was closed. Setup never opens it again.",
  file_changed: "The project is active, and its file changed. Changing an active project isn't supported yet.",
  not_available: "This project is suspended, archived, reserved or was made another way. Setup can't use it.",
  incomplete: "A result of an earlier step is missing.",
};
const steps: Partial<Record<SetupStepFailed["step"], string>> = {
  temporal_route: "Check TEMPORAL_ADDRESS and that Temporal runs.",
  storage_root: "Check FACTORY_DATA_ROOT.",
  repository_copy: "Check the repository, its branch and the login of gh.",
  settings: "The settings couldn't be resolved or stored.",
  runtime_release:
    "Check FACTORY_CLAUDE_PROGRAM. Open items keep the release they started with, and a revoked release is never used again.",
  capacity: "The project has another run slot, such as one for another FACTORY_HOST_ID.",
  access: "An identity, the settings or the release is missing.",
};

export function setupMessage(error: unknown): string {
  if (error instanceof SetupProblem) return error.message;
  if (error instanceof SetupRefused)
    return `${error.line === undefined ? "" : `Project file, line ${error.line}: `}${refusals[error.code]}`;
  if (error instanceof ProvisionError) return provisions[error.code];
  if (error instanceof SetupStepFailed)
    return [
      `Setup failed at step ${error.step}. ${steps[error.step] ?? ""}`.trim(),
      error.active ? "The project stays active." : "The project isn't open yet.",
      "Run the same command again to repeat it.",
    ].join(" ");
  return "Project setup failed.";
}

export async function projectCommand(
  args: readonly string[],
  env: Env = process.env,
  outside: Partial<Outside> = {},
): Promise<string> {
  const [verb, file] = args;
  if (verb === "archive" || verb === "delete")
    throw new SetupProblem("Archiving or deleting a project isn't supported yet.");
  if (verb !== "setup" || !file || args.length !== 2) throw new SetupProblem("Use: project setup <file>");
  const projectId = await setUp(file, env, {
    namespace: ensureNamespace,
    copy: copyFromGitHub,
    ...outside,
  });
  return `Project ${projectId} is active. Add it to FACTORY_PROJECTS and restart the worker and the runner: they read it only at their start.`;
}
