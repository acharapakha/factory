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
import { isDeepStrictEqual } from "node:util";
import {
  type ChangeProjectCommand,
  type ClientPrincipal,
  type CommandId,
  type Digest,
  formats,
  OWNER_CHANNELS,
  PROJECT_PROBLEMS,
  type ProjectId,
  type ProjectRequestProblemCode,
  type RequestProjectInput,
  type SwitchProjectPlaceInput,
  validateChangeProjectCommand,
  validateClientPrincipal,
  validateCommandId,
  validateContract,
  validateDigest,
  validateId,
  validateInstant,
  validateProjectId,
  validateProjectName,
  validateRequestProjectInput,
  validateSwitchProjectPlaceInput,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  type ModelSelection,
  type ProjectEnvironment,
  projectEnvironment,
} from "@acharapakha/factory-features/projects/api";

type RequestIdentity = { instanceId: string; principalScopeId: string; requestId: string };
type Addition = Pick<RequestProjectInput, "repository" | "linearTeam" | "providers" | "allowedHosts">;
/** What the owner wants to be different. Everything that isn't named stays as it is. */
export type ProjectSettingsChange = {
  projectId: ProjectId;
  /** What the caller had seen. The same command against another revision is another command. */
  expectedRevision?: string;
  linearTeams?: readonly string[];
  teams?: Readonly<NonNullable<ChangeProjectCommand["teams"]>>;
  environment?: ProjectEnvironment | null;
  approveSetup?: string;
  model?: string;
  effort?: string;
  modelSelection?: ModelSelection | null;
  workType?: string;
};
export type ChangeRequest = RequestIdentity & {
  change: ProjectSettingsChange;
  name: string;
  since: string;
  internet?: never;
};
export type AdditionRequest = RequestIdentity &
  Addition & {
    name: string;
    since: string;
    /** Decided at acceptance. Older requests without a decision are listed. */
    internet?: "open" | "listed";
  };
export type ProjectRequest = AdditionRequest | ChangeRequest;
export const isChange = (request: ProjectRequest): request is ChangeRequest => "change" in request;

type Team = { key: string; name: string };
export type ProjectRequestFound = {
  repository: string;
  account: string;
  baseBranch: string;
  team: Team;
  profile: string;
  model: string;
  effort: string;
  workType: string;
  allowedHosts: readonly [];
  approvedHosts?: readonly string[];
  packageHosts?: readonly string[];
  skippedPaths: readonly string[];
  questionNotice?: string;
};

const states = ["checking", "setting_up", "starting", "ready", "down", "refused"] as const;
const steps = [
  "checking",
  "temporal_route",
  "nats_account",
  "storage_root",
  "knowledge_index",
  "repository_copy",
  "ticket_tracker",
  "settings",
  "runtime_release",
  "capacity",
  "access",
] as const;
export type ProjectRequestProblem = {
  step: (typeof steps)[number];
  code: ProjectRequestProblemCode;
  subject?: string;
  /** The project that `subject` names. Never sent: the API names it only to a login that can open this project. */
  subjectId?: ProjectId;
  /** The tracker's key of the open ticket, never its title. */
  ticket?: string;
  matches?: readonly Team[];
  missingHosts?: readonly string[];
  missingRoles?: readonly string[];
};

export type ProjectRequestState = {
  state: (typeof states)[number];
  projectId: ProjectId;
  since: string;
  /** `since` of the request that it belongs to. A request whose old files were half removed can come again. */
  requestedAt?: string;
  draftDigest?: Digest;
  /** A change only: the file as it was. Until the new one is in its place, every start uses this one. */
  earlierDigest?: Digest;
  /** A validated model change awaits an idle project. */
  modelWaiting?: true;
  /** A change only: setup of the new file failed, so the earlier one is set up again. `problem` says why. */
  restoring?: true;
  found?: ProjectRequestFound;
  problem?: ProjectRequestProblem;
};

export type ProjectRequestHold = { kind: "backup"; since: string };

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

// A change can carry the environment from a full project file plus its request envelope.
const changeLimit = 68 * 1024;
const requestLimit = 8 * 1024;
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
    earlier: join(folder, `${key}.earlier.yaml`),
    found: join(folder, `${key}.found.json`),
    settings: join(folder, `${key}.settings.json`),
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

export const uuid = (value: unknown): value is ProjectId => validateProjectId(value) && formats.uuid(value);
const printable = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.isWellFormed() && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value);

function teamName(value: unknown): value is string {
  return printable(value) && value === value.trim() && Array.from(value).length <= 100;
}

function isSettingsChange(value: unknown): value is ProjectSettingsChange {
  if (
    !fields(
      value,
      ["projectId"],
      [
        "approveSetup",
        "environment",
        "linearTeams",
        "teams",
        "model",
        "effort",
        "modelSelection",
        "workType",
        "expectedRevision",
      ],
    ) ||
    !uuid(value.projectId)
  )
    return false;
  const {
    linearTeams: names,
    teams,
    projectId: _,
    expectedRevision,
    environment,
    approveSetup,
    modelSelection,
    ...ids
  } = value;
  if (
    approveSetup !== undefined &&
    (environment !== undefined || typeof approveSetup !== "string" || !approveSetup.trim())
  )
    return false;
  if (environment !== undefined && environment !== null) {
    const checked = projectEnvironment(environment);
    if (typeof checked === "string" || !isDeepStrictEqual(checked, environment)) return false;
  }
  return (
    (expectedRevision === undefined || validateId(expectedRevision)) &&
    (modelSelection === undefined ||
      (validateChangeProjectCommand({ modelSelection }) && ids.model === undefined && ids.effort === undefined)) &&
    (teams === undefined || validateChangeProjectCommand({ teams })) &&
    (teams !== undefined ||
      names !== undefined ||
      approveSetup !== undefined ||
      environment !== undefined ||
      modelSelection !== undefined ||
      Object.keys(ids).length > 0) &&
    Object.values(ids).every((id) => validateId(id)) &&
    (!("linearTeams" in value) ||
      (Array.isArray(names) && names.length > 0 && names.every(teamName) && new Set(names).size === names.length))
  );
}

function isRequest(value: unknown, size: number): value is ProjectRequest {
  const identity = ["instanceId", "principalScopeId", "requestId", "name", "since"];
  if (!fields(value, identity, ["repository", "linearTeam", "providers", "allowedHosts", "internet", "change"]))
    return false;
  if (size > ("change" in value ? changeLimit : requestLimit)) return false;
  const { instanceId, principalScopeId, since, internet = "listed", ...input } = value;
  return (
    ("change" in value
      ? fields(value, [...identity, "change"]) && isSettingsChange(value.change)
      : validateRequestProjectInput(input) &&
        repositoryName(input.repository) !== undefined &&
        (internet === "listed" || (internet === "open" && input.allowedHosts === undefined))) &&
    validateId(instanceId) &&
    validateId(principalScopeId) &&
    uuid(value.requestId) &&
    validateProjectName(value.name) &&
    validateInstant(since)
  );
}

const isTeam = (value: unknown) => fields(value, ["key", "name"]);

/** The contract lets clients pass over what is new. The launcher's own records have nothing that isn't named here. */
function isClosedFound(value: unknown): boolean {
  const own = ["repository", "account", "baseBranch", "team", "profile", "model", "effort", "workType"];
  return (
    fields(value, [...own, "allowedHosts", "skippedPaths"], ["questionNotice", "packageHosts", "approvedHosts"]) &&
    isTeam(value.team)
  );
}
function isClosedProblem(value: unknown): value is Record<string, unknown> {
  return (
    fields(value, ["step", "code"], ["subject", "subjectId", "ticket", "matches", "missingHosts", "missingRoles"]) &&
    steps.some((step) => step === value.step) &&
    PROJECT_PROBLEMS.has(value.code) &&
    (!("subjectId" in value) || uuid(value.subjectId)) &&
    (!("matches" in value) || (Array.isArray(value.matches) && value.matches.every(isTeam)))
  );
}

/** Whether the contract lets a client see this. One bad row would make it refuse the whole list. */
function listed({ found, problem, ...row }: Readonly<Record<string, unknown>>): boolean {
  if ((found !== undefined && !isClosedFound(found)) || (problem !== undefined && !isClosedProblem(problem)))
    return false;
  const { subjectId: _, ...shown } = problem ?? {};
  const request = { name: "name", repository: "owner/repository", linearTeam: "team" };
  return validateContract("urn:factory:projects:InstanceProjects:1", {
    acceptsProjects: true,
    projects: [{ ...request, ...row, ...(found !== undefined && { found }), ...(problem && { problem: shown }) }],
  }).ok;
}

export function isProjectRequestFound(value: unknown): value is ProjectRequestFound {
  return value !== undefined && listed({ state: "checking", found: value });
}

/** Whether this may be the reason of a refusal. */
export function isProjectRequestProblem(value: unknown): value is ProjectRequestProblem {
  return value !== undefined && listed({ state: "refused", problem: value });
}

function isState(value: unknown): value is ProjectRequestState {
  return (
    fields(
      value,
      ["state", "projectId", "since"],
      ["requestedAt", "draftDigest", "earlierDigest", "restoring", "modelWaiting", "found", "problem"],
    ) &&
    (!("requestedAt" in value) || validateInstant(value.requestedAt)) &&
    states.some((state) => state === value.state) &&
    uuid(value.projectId) &&
    (!("draftDigest" in value) || validateDigest(value.draftDigest)) &&
    (!("earlierDigest" in value) || validateDigest(value.earlierDigest)) &&
    (!("modelWaiting" in value) ||
      (value.modelWaiting === true &&
        value.state === "checking" &&
        validateDigest(value.draftDigest) &&
        validateDigest(value.earlierDigest))) &&
    (!("restoring" in value) || (value.restoring === true && value.state === "setting_up" && "problem" in value)) &&
    ((value.state !== "setting_up" && value.state !== "starting") || "draftDigest" in value) &&
    listed({
      ...Object.fromEntries(
        Object.entries(value).filter(
          ([field]) => !["draftDigest", "earlierDigest", "restoring", "requestedAt", "modelWaiting"].includes(field),
        ),
      ),
      // No client sees this problem until the request is refused with it.
      ...(value.restoring === true && { state: "refused" }),
    })
  );
}

/** The state if it belongs to this request, and not to an expired one with the same ID or to another project. */
export function stateFor(request: ProjectRequest, state: ProjectRequestState | undefined) {
  const { since } = request;
  if (isChange(request) && state?.projectId !== request.change.projectId) return undefined;
  return state?.requestedAt === undefined || state.requestedAt === since ? state : undefined;
}

function errorCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}

export function privateFolder(folder: string): void {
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
  const prefix = `.${basename(file).replace(/\.(request|control)\.json$/, "")}.`;
  const request = fstatSync(fd, { bigint: true });
  for (const name of readdirSync(folder)) {
    if (!name.startsWith(prefix) || !name.endsWith(".new") || !formats.uuid(name.slice(prefix.length, -4))) continue;
    const path = join(folder, name);
    const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (stat?.isFile() && stat.dev === request.dev && stat.ino === request.ino) removeTemporary(path);
  }
  syncFolder(folder);
}

export const isNamedProjectFile = (name: string) => !name.startsWith(".") && name.endsWith(".yaml");
export const legacyProjectMode = (mode: number) => (mode & ~0o044) === 0o600;

function loneLegacyProject(home: string) {
  const folder = join(home, "projects");
  if (!lstatSync(folder, { throwIfNoEntry: false })) return true;
  privateFolder(folder);
  return !readdirSync(folder).some(isNamedProjectFile);
}

// The launcher installs a named project by linking its draft and keeps both names.
function linkedDraft(file: string, fd: number) {
  const folder = join(dirname(dirname(file)), "project-requests");
  privateFolder(folder);
  const project = fstatSync(fd, { bigint: true });
  return readdirSync(folder).some((name) => {
    if (!/^[0-9a-f]{64}\.draft\.yaml$/.test(name)) return false;
    const draft = lstatSync(join(folder, name), { bigint: true, throwIfNoEntry: false });
    return draft?.dev === project.dev && draft.ino === project.ino && draft.nlink === 2n;
  });
}

export function readPrivateText(file: string, limit: number, kind: "record" | "named" | "legacy" = "record") {
  return readPrivateFile(file, limit, kind)?.text;
}

function readPrivateFile(file: string, limit: number, kind: "record" | "named" | "legacy") {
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
    const mode = stat.mode & 0o7777;
    if (
      !stat.isFile() ||
      stat.uid !== process.getuid?.() ||
      stat.size > limit ||
      (mode !== 0o600 && !(kind === "legacy" && legacyProjectMode(mode) && loneLegacyProject(dirname(file))))
    )
      throw new Error("Unsafe project request record.");
    // Without a name left, it was replaced after it was opened. It is still whole, and as it was a moment ago.
    if (stat.nlink > 1 && !(kind === "named" && stat.nlink === 2 && linkedDraft(file, fd))) {
      if (file.endsWith(".request.json") || file.endsWith(".control.json")) finishPublication(file, fd);
      if (fstatSync(fd).nlink > 1) throw new Error("Linked project request record.");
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
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)), size };
  } finally {
    closeSync(fd);
  }
}

function readRecord<T>(
  file: string,
  valid: (value: unknown, size: number) => value is T,
  limit = requestLimit,
): T | undefined {
  const record = readPrivateFile(file, limit, "record");
  if (!record) return;
  let value: unknown;
  try {
    value = JSON.parse(record.text);
  } catch {
    throw new Error("Project request record is not valid UTF-8 JSON.");
  }
  if (!valid(value, record.size)) throw new Error("Invalid project request record.");
  return value;
}

export function readRequest(file: string): ProjectRequest | undefined {
  if (!/^[0-9a-f]{64}\.request\.json$/.test(basename(file))) throw new Error("Invalid project request file name.");
  const request = readRecord(file, isRequest, changeLimit);
  if (request && basename(file) !== `${requestKey(request)}.request.json`)
    throw new Error("Project request record does not match its file name.");
  return request;
}

export function encodeState(state: ProjectRequestState): string | undefined {
  const text = JSON.stringify(state);
  return Buffer.byteLength(text) <= stateLimit && isState(JSON.parse(text)) ? text : undefined;
}

export function readState(file: string): ProjectRequestState | undefined {
  if (!/^[0-9a-f]{64}\.state\.json$/.test(basename(file))) throw new Error("Invalid project request state file name.");
  return readRecord(file, isState, stateLimit);
}

/** Publish a complete request once and return the original on repeat or conflict. */
export async function store(folder: string, request: ProjectRequest) {
  privateFolder(folder);
  const text = JSON.stringify(request);
  const candidate: unknown = JSON.parse(text);
  if (!isRequest(candidate, Buffer.byteLength(text))) throw new Error("Invalid project request record.");
  const key = requestKey(candidate);
  const { request: file } = requestPaths(folder, key);
  const stored = await publish(file, text, key);
  const current = readRequest(file);
  if (!current) throw new Error("Project request vanished after publication.");
  syncFolder(folder);
  const same = sameRequest(current, candidate);
  const status = stored ? "stored" : same ? "existing" : "conflict";
  return { status, request: current };
}

/** Compare only what was asked. The first acceptance fixes the time and internet access. */
export function sameRequest(one: ProjectRequest, other: ProjectRequest) {
  const content = ({ since: _since, internet: _internet, ...input }: ProjectRequest) => input;
  return isDeepStrictEqual(content(one), content(other));
}

async function publish(file: string, text: string, key: string) {
  const next = join(dirname(file), `.${key}.${randomUUID()}.new`);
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

  return stored;
}

// One outstanding command per project. Only this launcher may take it. The receipt lives in the database.
type ControlBase = { projectId: ProjectId; bootId: string; instanceId: string };
export type LifecycleControl = ControlBase & {
  commandId: string;
  channel: Extract<ClientPrincipal, { verifiedOwnerChannel: true }>["channel"];
  expectedRevision: string;
  variant: "suspend" | "resume";
};
/** The owner's choice of a place with the digest of the words that they confirmed, and the login that confirmed. */
export type PlaceControl = ControlBase & {
  commandId: CommandId;
  variant: "place";
  principal: ClientPrincipal;
  choice: Pick<SwitchProjectPlaceInput, "place" | "readable" | "commands">;
  digest: Digest;
  challengeId: string;
};
export type Control = LifecycleControl | PlaceControl;

function isPlaceControl(value: unknown): value is PlaceControl {
  return (
    fields(value, [
      "projectId",
      "bootId",
      "instanceId",
      "commandId",
      "variant",
      "principal",
      "choice",
      "digest",
      "challengeId",
    ]) &&
    value.variant === "place" &&
    uuid(value.projectId) &&
    uuid(value.bootId) &&
    validateCommandId(value.commandId) &&
    validateClientPrincipal(value.principal) &&
    value.instanceId === value.principal.actor.instanceId &&
    fields(value.choice, ["place"], ["readable", "commands"]) &&
    validateSwitchProjectPlaceInput({ ...value.choice, requestId: value.commandId }) &&
    validateDigest(value.digest) &&
    uuid(value.challengeId)
  );
}

function isControl(value: unknown): value is Control {
  if (isPlaceControl(value)) return true;
  return (
    fields(value, ["projectId", "bootId", "instanceId", "channel", "commandId", "expectedRevision", "variant"]) &&
    uuid(value.projectId) &&
    uuid(value.bootId) &&
    validateId(value.instanceId) &&
    OWNER_CHANNELS.some((channel) => channel === value.channel) &&
    validateCommandId(value.commandId) &&
    validateId(value.expectedRevision) &&
    (value.variant === "suspend" || value.variant === "resume")
  );
}

export function readControl(file: string) {
  const input = readRecord(file, isControl, changeLimit);
  if (input && basename(file) !== `${input.projectId}.control.json`) throw new Error("Wrong project control file");
  return input;
}

export const controlFile = (folder: string, projectId: string) => join(folder, `${projectId}.control.json`);

export async function storeControl(folder: string, input: Control) {
  privateFolder(folder);
  if (!isControl(input) || Buffer.byteLength(JSON.stringify(input)) > changeLimit)
    throw new Error("Invalid project command");
  const file = controlFile(folder, input.projectId);
  if (await publish(file, JSON.stringify(input), input.projectId)) return file;
  const prior = readControl(file);
  if (!prior || prior.commandId !== input.commandId || prior.bootId !== input.bootId) return;
  const asked = (control: Control) =>
    control.variant === "place" ? [control.choice, control.digest] : [control.variant, control.expectedRevision];
  if (!isDeepStrictEqual(asked(prior), asked(input))) return "conflict";
  // A newer answer to the same words has to wait until the older one is through.
  if (prior.variant === "place" && input.variant === "place" && prior.challengeId !== input.challengeId) return;
  return file;
}
