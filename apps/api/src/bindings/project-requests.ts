import { randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  unlinkSync,
} from "node:fs";
import { open } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  type Digest,
  formats,
  type ProjectId,
  validateDigest,
  validateGitBranchName,
  validateId,
  validateInstant,
  validateProjectId,
  validateProjectName,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";

type RequestIdentity = { instanceId: string; principalScopeId: string; requestId: string };
export type ProjectRequest = RequestIdentity & { repository: string; linearTeam: string; name: string; since: string };

type Team = { key: string; name: string };
export type ProjectRequestFound = {
  repository: string;
  account: string;
  baseBranch: string;
  team: Team;
  profile: string;
  model: string;
  workType: string;
  allowedHosts: readonly [];
  skippedPaths: readonly string[];
};

const states = ["checking", "setting_up", "starting", "ready", "down", "refused"] as const;
const problemCodes = [
  "repository_not_found",
  "repository_empty",
  "no_push_access",
  "github_login",
  "linear_login",
  "team_not_found",
  "team_ambiguous",
  "team_in_use",
  "repository_in_use",
  "name_in_use",
  "too_many_projects",
  "passthrough_on",
  "project_files_invalid",
  "factory_outdated",
  "setup_failed",
] as const;
export type ProjectRequestProblem = {
  step: string;
  code: (typeof problemCodes)[number];
  subject?: string;
  matches?: readonly Team[];
};

export type ProjectRequestState = {
  state: (typeof states)[number];
  projectId: ProjectId;
  since: string;
  draftDigest?: Digest;
  found?: ProjectRequestFound;
  problem?: ProjectRequestProblem;
};

export type ProjectRequestHold = { kind: "update" | "backup"; since: string; projects?: readonly ProjectId[] };

export type ProjectAdditions =
  | { open: true }
  | { open: false; because: "maintenance"; busy?: boolean; holdSince?: string }
  | { open: false; because: "restart_needed"; busy?: boolean };

export function isProjectAdditions(value: unknown): value is ProjectAdditions {
  if (fields(value, ["open"]) && value.open === true) return true;
  return (
    fields(value, ["open", "because"], ["busy", "holdSince"]) &&
    value.open === false &&
    (!("busy" in value) || typeof value.busy === "boolean") &&
    (value.because === "maintenance"
      ? !("holdSince" in value) || typeof value.holdSince === "string"
      : value.because === "restart_needed" && !("holdSince" in value))
  );
}

const requestLimit = 4096;
export const stateLimit = 64 * 1024;
const keyPattern = /^[0-9a-f]{64}$/;
const repositoryPattern =
  /^(?:https:\/\/github\.com\/)?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}\/([A-Za-z0-9_.-]{1,100})$/;

function repositoryName(repository: unknown): string | undefined {
  if (typeof repository !== "string") return undefined;
  const name = repositoryPattern.exec(repository.replace(/(?:\.git)?\/?$/i, ""))?.[1];
  return name && name !== "." && name !== ".." && !/\.git$/i.test(name) ? name : undefined;
}

export function nameOf(repository: string): string | undefined {
  const name = repositoryName(repository)
    ?.toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/^[^a-z]+/, "")
    .slice(0, 64)
    .replace(/-+$/, "");
  return validateProjectName(name) ? name : undefined;
}

export function requestKey({ instanceId, principalScopeId, requestId }: RequestIdentity): string {
  return digest({ instanceId, principalScopeId, requestId }).slice("sha256:".length);
}

export function requestPaths(folder: string, key: string) {
  if (!keyPattern.test(key)) throw new Error("Invalid project request key.");
  return {
    request: join(folder, `${key}.request.json`),
    state: join(folder, `${key}.state.json`),
    draft: join(folder, `${key}.draft.yaml`),
    found: join(folder, `${key}.found.json`),
  };
}

function fields(
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    required.every((key) => Object.hasOwn(value, key)) &&
    Object.keys(value).every((key) => required.includes(key) || optional.includes(key))
  );
}

const uuid = (value: unknown): value is ProjectId => validateProjectId(value) && formats.uuid(value);
const printable = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.isWellFormed() && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value);

function teamName(value: unknown): value is string {
  return printable(value) && value === value.trim() && Array.from(value).length <= 100;
}

function isRequest(value: unknown): value is ProjectRequest {
  return (
    fields(value, ["instanceId", "principalScopeId", "requestId", "repository", "linearTeam", "name", "since"]) &&
    validateId(value.instanceId) &&
    validateId(value.principalScopeId) &&
    uuid(value.requestId) &&
    repositoryName(value.repository) !== undefined &&
    teamName(value.linearTeam) &&
    validateProjectName(value.name) &&
    validateInstant(value.since)
  );
}

function isTeam(value: unknown): value is Team {
  return (
    fields(value, ["key", "name"]) &&
    typeof value.key === "string" &&
    /^[A-Za-z0-9_-]{1,64}$/.test(value.key) &&
    teamName(value.name)
  );
}

export function isProjectRequestFound(value: unknown): value is ProjectRequestFound {
  return (
    fields(value, [
      "repository",
      "account",
      "baseBranch",
      "team",
      "profile",
      "model",
      "workType",
      "allowedHosts",
      "skippedPaths",
    ]) &&
    repositoryName(value.repository) !== undefined &&
    typeof value.account === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$/.test(value.account) &&
    validateGitBranchName(value.baseBranch) &&
    isTeam(value.team) &&
    validateId(value.profile) &&
    validateId(value.model) &&
    validateId(value.workType) &&
    Array.isArray(value.allowedHosts) &&
    value.allowedHosts.length === 0 &&
    Array.isArray(value.skippedPaths) &&
    value.skippedPaths.every(printable)
  );
}

export function isProjectRequestProblem(value: unknown): value is ProjectRequestProblem {
  return (
    fields(value, ["step", "code"], ["subject", "matches"]) &&
    typeof value.step === "string" &&
    /^[a-z][a-z0-9_]{0,63}$/.test(value.step) &&
    problemCodes.some((code) => code === value.code) &&
    (!("subject" in value) || validateId(value.subject)) &&
    (!("matches" in value) || (Array.isArray(value.matches) && value.matches.every(isTeam)))
  );
}

function isState(value: unknown): value is ProjectRequestState {
  return (
    fields(value, ["state", "projectId", "since"], ["draftDigest", "found", "problem"]) &&
    states.some((state) => state === value.state) &&
    uuid(value.projectId) &&
    validateInstant(value.since) &&
    (!("draftDigest" in value) || validateDigest(value.draftDigest)) &&
    (value.state === "checking" || value.state === "refused" || "draftDigest" in value) &&
    (!("found" in value) || isProjectRequestFound(value.found)) &&
    (!("problem" in value) || isProjectRequestProblem(value.problem)) &&
    (value.state !== "refused" || "problem" in value)
  );
}

function isHold(value: unknown): value is ProjectRequestHold {
  return (
    fields(value, ["kind", "since"], ["projects"]) &&
    (value.kind === "update" || value.kind === "backup") &&
    validateInstant(value.since) &&
    (!("projects" in value) ||
      (Array.isArray(value.projects) &&
        value.projects.every(uuid) &&
        new Set(value.projects).size === value.projects.length))
  );
}

function errorCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

function privateFolder(folder: string): void {
  const stat = lstatSync(folder);
  if (
    !stat.isDirectory() ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 0o7777) !== 0o700 ||
    realpathSync(folder) !== folder
  )
    throw new Error("The project requests folder must be a private canonical directory.");
}

function syncFolder(folder: string): void {
  const dir = openSync(folder, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    fsyncSync(dir);
  } finally {
    closeSync(dir);
  }
}

function removeTemporary(file: string): void {
  try {
    unlinkSync(file);
  } catch (error) {
    if (!errorCode(error, "ENOENT")) throw error;
  }
}

// A reader can finish publication if the writer paused or died between link and unlink.
function finishPublication(file: string, fd: number): void {
  const folder = dirname(file);
  const prefix = `.${basename(file, ".request.json")}.`;
  const request = fstatSync(fd, { bigint: true });
  for (const name of readdirSync(folder)) {
    if (!name.startsWith(prefix) || !name.endsWith(".new") || !formats.uuid(name.slice(prefix.length, -4))) continue;
    const path = join(folder, name);
    const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (stat?.isFile() && stat.dev === request.dev && stat.ino === request.ino) removeTemporary(path);
  }
  syncFolder(folder);
}

function readRecord<T>(file: string, valid: (value: unknown) => value is T, limit = requestLimit): T | undefined {
  if (file !== join(dirname(file), basename(file))) throw new Error("Invalid project request file name.");
  let fd: number;
  try {
    privateFolder(dirname(file));
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (errorCode(error, "ENOENT")) return undefined;
    throw error;
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o7777) !== 0o600 || stat.size > limit)
      throw new Error("Unsafe project request record.");
    if (stat.nlink !== 1) {
      if (stat.nlink > 1 && file.endsWith(".request.json")) finishPublication(file, fd);
      if (fstatSync(fd).nlink !== 1) throw new Error("Linked project request record.");
    }
    // Bound the read itself even if the file grows after fstat.
    const bytes = Buffer.alloc(limit + 1);
    let size = 0;
    while (size < bytes.length) {
      const count = readSync(fd, bytes, size, bytes.length - size, null);
      if (count === 0) break;
      size += count;
    }
    if (size > limit) throw new Error("Project request record is too large.");
    let value: unknown;
    try {
      value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
    } catch {
      throw new Error("Project request record is not valid UTF-8 JSON.");
    }
    if (!valid(value)) throw new Error("Invalid project request record.");
    return value;
  } finally {
    closeSync(fd);
  }
}

export function readRequest(file: string): ProjectRequest | undefined {
  if (!/^[0-9a-f]{64}\.request\.json$/.test(basename(file))) throw new Error("Invalid project request file name.");
  const request = readRecord(file, isRequest);
  if (request && basename(file) !== `${requestKey(request)}.request.json`)
    throw new Error("Project request record does not match its file name.");
  return request;
}

const stateLimit = 64 * 1024;

export function encodeState(state: ProjectRequestState): string | undefined {
  const text = JSON.stringify(state);
  return Buffer.byteLength(text) <= stateLimit && isState(JSON.parse(text)) ? text : undefined;
}

export function readState(file: string): ProjectRequestState | undefined {
  if (!/^[0-9a-f]{64}\.state\.json$/.test(basename(file))) throw new Error("Invalid project request state file name.");
  return readRecord(file, isState, stateLimit);
}

export function readHold(file: string): ProjectRequestHold | undefined {
  if (basename(file) !== "hold.json") throw new Error("Invalid project request hold file name.");
  return readRecord(file, isHold);
}

/** Publish a complete request once and return the original on repeat or conflict. */
export async function store(folder: string, request: ProjectRequest) {
  privateFolder(folder);
  const text = JSON.stringify(request);
  const candidate: unknown = JSON.parse(text);
  if (!isRequest(candidate) || Buffer.byteLength(text) > requestLimit)
    throw new Error("Invalid project request record.");
  const key = requestKey(candidate);
  const { request: file } = requestPaths(folder, key);
  const next = join(folder, `.${key}.${randomUUID()}.new`);
  let stored = false;
  const temporary = await open(next, "wx", 0o600);
  try {
    try {
      await temporary.chmod(0o600);
      await temporary.writeFile(text);
      await temporary.sync();
    } finally {
      await temporary.close();
    }
    try {
      linkSync(next, file);
      stored = true;
    } catch (error) {
      if (!errorCode(error, "EEXIST")) throw error;
    }
  } finally {
    removeTemporary(next);
  }

  const current = readRequest(file);
  if (!current) throw new Error("Project request vanished after publication.");
  syncFolder(folder);
  const same =
    current.repository === candidate.repository &&
    current.linearTeam === candidate.linearTeam &&
    current.name === candidate.name;
  const status = stored ? "stored" : same ? "existing" : "conflict";
  return { status, request: current };
}
