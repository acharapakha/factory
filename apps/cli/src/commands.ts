import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { operations } from "@acharapakha/factory-contracts/operations";
import { ApiError, type CallOptions, createClient } from "@acharapakha/factory-contracts/sdk";
import {
  type AgentReport,
  commandLine,
  OPEN_INTERNET_NOTICE,
  PROGRAM,
  projectClosed,
  TAKEOVER_DETAILS_UNAVAILABLE,
} from "@acharapakha/factory-contracts/words";
import type { Outcome, Verb } from "./index.ts";
import { InputCancelled, NoTerminal } from "./input-errors.ts";
import { setupProposal, shownProject } from "./project-text.ts";
import {
  digest,
  ID,
  type Intent,
  IntentConflict,
  isSeenStart,
  OPERATION,
  receiptStore,
  StoreUnavailable,
} from "./receipt-store.ts";
import { refusalMessage } from "./refusal-message.ts";
import type { Clock } from "./wait.ts";

export type Client = ReturnType<typeof createClient>;
type Version = Awaited<ReturnType<Client["getNewVersion"]>>;
export function versionLine(version: Version) {
  const command = commandLine(undefined, "new-version");
  const options =
    version.state === "available"
      ? ` ${command} now or ${command} once-idle.`
      : version.state === "waiting"
        ? ` ${command} cancel`
        : "";
  return version.sentence + options;
}

function versionText(version: Version) {
  const { running, available, changes, waitingFor, staysOpen } = version;
  return [
    `Running ${running}.${available ? ` Available ${available}.` : ""}`,
    ...(changes ?? []).map((line) => `  ${JSON.stringify(line)}`),
    versionLine(version),
    ...waitingFor.map((row) => `${row.ticket} (${row.projectId}, ${row.itemId})`),
    ...staysOpen.map((row) => `${row.ticket} (${row.projectId}, ${row.itemId}) — ${row.why}`),
  ].join("\n");
}

export function newVersionVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "new-version",
    usage: "[now | once-idle | cancel]",
    summary: "See the running and available versions, choose when to update or cancel the choice.",
    async run({ args }) {
      const [choice] = args;
      if (
        args.length > 1 ||
        (choice !== undefined && choice !== "now" && choice !== "once-idle" && choice !== "cancel")
      )
        return { status: "usage", message: `use ${PROGRAM} new-version [now | once-idle | cancel]` };
      return commands.own(async (client, call) => {
        const data = choice
          ? (await client.chooseNewVersion({ requestId: randomUUID(), choice }, call)).answer
          : await client.getNewVersion(call);
        return { status: "ok", data, text: versionText(data) };
      });
    },
  };
}

export type InstanceProjects = Awaited<ReturnType<Client["listInstanceProjects"]>>;
type RequestProjectInput = Parameters<Client["requestProject"]>[0];
type ProjectRequest = Omit<RequestProjectInput, "requestId"> & { readonly requestId?: string | undefined };
type ProjectChange = Parameters<Client["changeProject"]>[0]["payload"];
type Receipt = Awaited<ReturnType<Client["getCommand"]>>;
type Versions = Awaited<ReturnType<Client["getVersions"]>>;
type Json = string | number | boolean | null | readonly Json[] | { readonly [key: string]: Json };

interface Binding {
  readonly baseUrl: string;
  readonly token: string;
  // A login provider should keep this directory scoped to the same principal across renewals.
  readonly stateDir: string;
}

class Refusal extends Error {
  readonly code: string;
  readonly projects: readonly string[] | undefined;

  constructor(code: string, projects?: readonly string[]) {
    super(code);
    this.code = code;
    this.projects = projects;
  }
}

/** The text of a file of this user that nobody else can read, of 4096 bytes at most. `unlinked` refuses links too. */
function privateText(path: string, unlinked = false): string {
  // Without O_NONBLOCK, opening a pipe would wait for somebody to write into it.
  const file = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | (unlinked ? constants.O_NOFOLLOW : 0));
  try {
    // Of the file that was opened, so that no other one can take its place after the look.
    const stat = fstatSync(file);
    const others = stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0;
    if (!stat.isFile() || others || stat.size > 4096 || (unlinked && stat.nlink !== 1))
      throw new Refusal("unauthenticated");
    return readFileSync(file, "utf8");
  } finally {
    closeSync(file);
  }
}

/** The login in a file of its own. It wins over FACTORY_TOKEN, so an agent in the owner's terminal keeps its own login. */
function tokenIn(file: string): string {
  try {
    return privateText(file).trim();
  } catch {
    // Said without the path.
    throw new Refusal("unauthenticated");
  }
}

export function factoryHome(env: NodeJS.ProcessEnv = process.env) {
  const home = env.FACTORY_HOME ?? join(env.HOME ?? homedir(), ".factory");
  return isAbsolute(home) ? resolve(home) : undefined;
}

/** What the launcher wrote for the owner's terminal at its last start. */
function clientFile(home: string): { url: string; token: string } {
  let text: string;
  try {
    text = privateText(join(home, "client.json"), true);
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
    throw new Refusal(missing ? "client_unconfigured" : "unauthenticated");
  }
  try {
    const { url, token } = JSON.parse(text);
    if (typeof url === "string" && typeof token === "string") return { url, token };
  } catch {
    // Said below. A syntax error quotes the text, which holds the login.
  }
  throw new Refusal("client_unconfigured");
}

/** The factory that the variables name. Without any of the three, the one in the launcher's file. */
export function environmentBinding(env: NodeJS.ProcessEnv = process.env): Binding {
  const home = factoryHome(env);
  if (!home) throw new Refusal("invalid_factory_home");
  const { FACTORY_API_URL, FACTORY_STATE_DIR, FACTORY_TOKEN, FACTORY_TOKEN_FILE: file } = env;
  // Never one half from each: a login goes only to the address that came with it.
  const unset = [FACTORY_API_URL, FACTORY_TOKEN, file].every((value) => value === undefined);
  const written = unset ? clientFile(home) : undefined;
  const baseUrl = written ? written.url : FACTORY_API_URL;
  // "localhost:8090" parses, with "localhost:" as its protocol.
  if (!baseUrl || !["http:", "https:"].includes(URL.parse(baseUrl)?.protocol ?? "")) {
    throw new Refusal("client_unconfigured");
  }
  const token = written ? written.token : file ? tokenIn(file) : FACTORY_TOKEN;
  if (!token?.trim()) throw new Refusal("unauthenticated");
  // Commands of two logins don't share a folder.
  const stateDir = FACTORY_STATE_DIR || (file ? `${resolve(file)}.state` : home);
  return { baseUrl, token, stateDir };
}

/** For a program that an agent's app starts: it inherits the owner's environment, so FACTORY_TOKEN never counts. */
export function agentBinding(env: NodeJS.ProcessEnv = process.env): Binding {
  if (!env.FACTORY_TOKEN_FILE) throw new Refusal("agent_login_missing");
  return environmentBinding(env);
}

/** The local ticket bridge uses only a separate credential and a loopback API. */
export function localAgentBinding(env: NodeJS.ProcessEnv): Binding {
  const binding = agentBinding(env);
  const url = new URL(binding.baseUrl);
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1" || url.href !== `${url.origin}/`)
    throw new Refusal("client_unconfigured");
  return binding;
}

function supportsPublicV1(versions: Versions): boolean {
  return versions.families.some(({ family, majors }) => family === "public" && majors.includes(1));
}

type ClientFor = (projectId?: string) => Client;
type CheckLogin = {
  verify(binding: Binding, client: ClientFor, call: CallOptions): Promise<void>;
  allows(operationId: string): boolean;
};
const reads = new Set<string>(
  operations.filter(({ method }) => method === "GET").map(({ operationId }) => operationId),
);
// An operation missing from this client's catalogue cannot be assumed to be a read.
const chatOperation = (id: string) => reads.has(id) || id === "SubmitIntake" || id === "RequestProject";

/** Qualify each API and credential before the tool's first request outside capability discovery. */
export function chatLoginCheck(ticketTools = false): CheckLogin {
  const allowed = ticketTools ? (id: string) => reads.has(id) || id === "TakeOverWork" : chatOperation;
  let checked: { binding: Binding; allowed: boolean } | undefined;

  async function inspect(client: ClientFor, call: CallOptions) {
    const { operations, authorizedChoices, versions } = await client().getCapabilities(call);
    if (!supportsPublicV1(versions)) throw new Refusal("unsupported_version");
    if (!operations.every(allowed)) return false;
    // Only a project's operations tell an owner from a chat. The instance can give both the same answer.
    if (!authorizedChoices.length) throw new Refusal("agent_login_unproven");
    const projects = await Promise.all(authorizedChoices.map((id) => client(id).getProjectCapabilities(call)));
    return projects.every(({ operations }) => operations.every(allowed));
  }

  return {
    allows: allowed,
    async verify(binding, client, call) {
      if (checked?.binding.baseUrl !== binding.baseUrl || checked.binding.token !== binding.token) {
        checked = undefined;
        checked = { binding, allowed: await inspect(client, call) };
      }
      if (!checked.allowed) throw new Refusal("agent_login_required");
    },
  };
}

function knownFailure(error: unknown, commandId?: string): Outcome | undefined {
  const id = commandId === undefined ? {} : { commandId };
  if (error instanceof ApiError) return { status: "refused", code: error.problem.code, ...id };
  if (error instanceof Refusal) return { status: "refused", code: error.code, ...id, projects: error.projects };
  if (error instanceof StoreUnavailable) return { status: "refused", code: "receipt_store_unavailable", ...id };
  if (error instanceof IntentConflict) return { status: "refused", code: "IDEMPOTENCY_CONFLICT", ...id };
}

/** Codes of a connection that was never made. A dropped one has others. */
const NOT_CONNECTED: readonly unknown[] = ["ECONNREFUSED", "ENOTFOUND"];

function nothingAnswers(error: unknown): boolean {
  if (!(error instanceof TypeError)) return false;
  // A name with several addresses, such as localhost, fails with one error for each.
  const causes: unknown[] = error.cause instanceof AggregateError ? error.cause.errors : [error.cause];
  return causes.every((cause) => NOT_CONNECTED.includes((cause as NodeJS.ErrnoException | undefined)?.code));
}

function unknownOutcome({ project, commandId, start }: Intent): Outcome {
  if (!start) return { status: "unknown", commandId };
  const { ticketRef, workType, expectedRevision } = start;
  const type = workType ? ["--work-type", workType] : [];
  const retry = commandLine(
    project,
    "start",
    ticketRef,
    ...type,
    "--command-id",
    commandId,
    "--seen",
    expectedRevision,
  );
  return { status: "unknown", commandId, retry };
}

export function receiptOutcome(
  receipt: Awaited<ReturnType<Client["awaitDisposition"]>>,
  intent: Omit<Intent, "digest">,
): Outcome {
  if (!("projectId" in receipt) || receipt.operationName !== intent.operation || receipt.projectId !== intent.project) {
    return { status: "refused", code: "receipt_mismatch", commandId: intent.commandId };
  }
  switch (receipt.disposition) {
    case "applied": {
      if (!receipt.resultingRef) return { status: "refused", code: "receipt_mismatch", commandId: intent.commandId };
      const { kind, id } = receipt.resultingRef;
      return { status: "applied", commandId: intent.commandId, project: intent.project, result: { kind, id } };
    }
    case "declined": {
      const { code = "receipt_mismatch", recovery } = receipt.decline ?? {};
      const reason = recovery?.variant === "ref" ? recovery.recoveryRef : undefined;
      return { status: "declined", code, commandId: intent.commandId, reason };
    }
    case "accepted":
      return { status: "pending", commandId: intent.commandId };
  }
}

interface Options extends Pick<CallOptions, "onAgentReports"> {
  readonly clock?: Clock;
  readonly env?: NodeJS.ProcessEnv;
  readonly requestMs?: number;
  readonly dispositionMs?: number;
  /** How long to look what comes of a request for a project. Setup can take longer. */
  readonly projectMs?: number;
  readonly signal?: AbortSignal | undefined;
  readonly checkLogin?: CheckLogin;
}

export function createCommands(
  binding: () => Binding,
  {
    requestMs = 30_000,
    dispositionMs = 2_000,
    projectMs = 20_000,
    signal,
    checkLogin,
    clock,
    env,
    onAgentReports,
  }: Options = {},
) {
  const request = { timeoutMs: requestMs };
  // Counts the commands about to be sent, so that a read can tell whether one went out during it.
  let sends = 0;

  /** Only for a failure before a command was sent: `knownFailure` also serves after that. */
  function unreachable(error: unknown): Outcome | undefined {
    if (!nothingAnswers(error)) return;
    return { status: "refused", code: "api_unreachable", origin: new URL(binding().baseUrl).origin };
  }

  async function context() {
    const bound = binding();
    const { stateDir, baseUrl, token } = bound;
    const base = new URL(baseUrl).href.replace(/\/$/, "");
    const client = (projectId?: string, beforeSend?: () => Promise<void>) =>
      createClient({
        baseUrl: base,
        ...(signal && { signal }),
        token,
        ...(projectId === undefined ? {} : { projectId }),
        ...(beforeSend === undefined ? {} : { beforeSend }),
        onDeprecation: () => {},
      });
    await checkLogin?.verify(bound, client, request);
    return { client, store: receiptStore(stateDir, base), binding: { baseUrl: base, token } };
  }

  function requireAgentOperations(operations: readonly string[]) {
    if (checkLogin && !operations.every(checkLogin.allows)) throw new Refusal("agent_login_required");
  }

  async function instance(client: ClientFor) {
    const discovery = client();
    if (!supportsPublicV1(await discovery.getVersions(request))) throw new Refusal("unsupported_version");
    const { authorizedChoices, operations, versions } = await discovery.getCapabilities(request);
    if (!supportsPublicV1(versions)) throw new Refusal("unsupported_version");
    requireAgentOperations(operations);
    return { authorizedChoices, operations };
  }

  async function projectCapabilities(client: Client) {
    const capabilities = await client.getProjectCapabilities(request);
    requireAgentOperations(capabilities.operations);
    return capabilities;
  }

  async function version(client: ClientFor, operations: readonly string[]) {
    if (!operations.includes("GetNewVersion")) return;
    try {
      return await client().getNewVersion(request);
    } catch (error) {
      if (error instanceof ApiError && error.problem.code === "access_denied") return;
      throw error;
    }
  }

  async function discover(client: ClientFor, project: string | undefined, operations: readonly string[]) {
    const { authorizedChoices, operations: offered } = await instance(client);
    if (project === undefined && authorizedChoices.length > 1) throw new Refusal("project_required", authorizedChoices);
    const selected =
      project === undefined ? authorizedChoices[0] : authorizedChoices.find((choice) => choice === project);
    if (selected === undefined) throw new Refusal("access_denied");
    const scoped = client(selected);
    const capabilities = await projectCapabilities(scoped);
    if (!supportsPublicV1(capabilities.versions)) throw new Refusal("unsupported_version");
    if (operations.some((operation) => !capabilities.operations.includes(operation))) {
      throw new Refusal("operation_unavailable");
    }
    return {
      client: scoped,
      project: selected,
      operations: capabilities.operations,
      version: () => version(client, offered),
    };
  }

  async function resolveReceipt(client: Client, receipt: Receipt, intent: Intent, call: CallOptions): Promise<Outcome> {
    const outcome = receiptOutcome(receipt, intent);
    if (outcome.status !== "pending") return outcome;
    try {
      return receiptOutcome(await client.awaitDisposition(intent.commandId, call), intent);
    } catch (error) {
      return knownFailure(error, intent.commandId) ?? outcome;
    }
  }

  /** Looks for a while what comes of a request. The factory has it already, so a look that fails changes nothing. */
  async function follow(client: Client, requestId: string, first: InstanceProjects["projects"][number]) {
    let row = first;
    let rows: InstanceProjects["projects"] = [];
    const now = clock?.now ?? Date.now;
    const end = now() + projectMs;
    const left = () => (signal?.aborted ? 0 : end - now());
    const over = () => ["ready", "down", "refused"].includes(row.state);
    async function look() {
      const timeoutMs = Math.min(requestMs, left());
      if (timeoutMs <= 0) return;
      const list = await client.listInstanceProjects({ timeoutMs }).catch(() => undefined);
      rows = list?.projects ?? rows;
      row = rows.find((each) => each.requestId === requestId) ?? row;
    }
    // The answer to a repeated request can be final, but only the list says why.
    if (over()) await look();
    while (!over() && left() > 0) {
      const delay = Math.min(1_000, left());
      if (clock) await clock.pause(delay);
      else await pause(delay, undefined, { signal }).catch(() => {});
      await look();
    }
    const project = shownProject(row, rows);
    const { state, problem } = row;
    // A project that is ready has no problem that this version knows. Whatever a newer one means, it isn't success.
    const stopped = state === "refused" || state === "down" || (over() && problem !== undefined);
    return { state, project, stopped: stopped && { code: problem?.code ?? `project_${state}`, sentence: project.now } };
  }

  /** The project that the owner named, with its revision. A login that may not see it gets no other answer. */
  async function ownProject(name: string, selected: string | undefined) {
    const { client } = await context();
    const { operations } = await instance(client);
    if (!operations.includes("ListInstanceProjects")) throw new Refusal("operation_unavailable");
    const { projects, closedBecause } = await client().listInstanceProjects(request);
    const matches = projects.filter((row) => row.revision && (row.name === name || row.projectId === name));
    const [row] = matches;
    const { projectId, revision } = row ?? {};
    if (matches.length !== 1 || !row || !projectId || !revision || (selected && projectId !== selected))
      throw new Refusal("access_denied");
    const closed = closedBecause && {
      status: "refused" as const,
      code: "projects_closed",
      sentence: projectClosed(closedBecause),
    };
    return {
      client: client(),
      project: projectId,
      name: row.name,
      revision,
      closed,
      proposal: setupProposal(row.environment),
      modelChoices: row.modelChoices,
      modelPoolWaiting: row.modelPoolWaiting,
    };
  }

  return {
    clock,
    /** An installation-wide call by the owner. */
    async own(run: (client: Client, call: CallOptions) => Promise<Outcome>): Promise<Outcome> {
      try {
        const { client } = await context();
        await instance(client);
        return await run(client(), request);
      } catch (error) {
        return knownFailure(error) ?? unreachable(error) ?? { status: "refused", code: "request_failed" };
      }
    },
    /** Asks for other settings, and looks for a while what comes of it. Its receipt says only that it was taken in. */
    async changeProject(
      name: string,
      selected: string | undefined,
      payload: ProjectChange,
      approveSetup?: string,
    ): Promise<Outcome> {
      try {
        const { client, project, name: projectName, revision, closed, proposal } = await ownProject(name, selected);
        if (closed) return closed;
        if (approveSetup !== undefined) {
          if (!proposal)
            return {
              status: "refused",
              code: "no_setup",
              sentence:
                "No current setup proposal. Start a ticket with --tools configured, then run factory project list.",
            };
          if (approveSetup !== proposal.digest)
            return {
              status: "refused",
              code: "stale_setup",
              sentence: "The setup proposal changed. Review it again with factory project list.",
            };
          payload = { ...payload, environment: JSON.stringify({ approveSetup: proposal.proposedInstructions }) };
        }
        const requestId = randomUUID();
        const result = await this.submit({
          project,
          commandId: requestId,
          operation: "ChangeProject",
          takenIn: true,
          input: { expectedRevision: revision, payload: { ...payload } },
          send: (api, commandId, input, call) =>
            api.changeProject({ ...input, commandId, schemaId: "urn:factory:projects:ChangeProjectCommand:1" }, call),
        });
        const answer = { status: "project_request", requestId, change: true } as const;
        if (result.status === "unknown")
          return { ...answer, state: "unknown", message: "It is not known whether the factory has the change." };
        if (result.status !== "pending") return result;
        const {
          state,
          stopped,
          project: row,
        } = await follow(client, requestId, {
          name: projectName,
          changeOf: project,
          state: "checking",
        });
        if (stopped) return { status: "refused", ...stopped };
        if (state !== "ready")
          return { ...answer, state: "pending", project: row, message: `The factory has the change. ${row.now}` };
        const own =
          payload.model || payload.effort
            ? ` If another project has the same profile name, this one has a profile of its own in its file now: p-${project.slice(0, 8)}.`
            : "";
        const restart =
          payload.environment !== undefined ? " Environment changes take effect after the project restarts." : "";
        const legacyNotice = (payload.model || payload.effort) && row.modelChoices?.legacyNotice;
        const text = `${row.name}: ${legacyNotice || `The new settings count from the next ticket.${own}${restart}`}`;
        return { status: "ok", data: { project: row, settled: true }, text };
      } catch (error) {
        return knownFailure(error) ?? unreachable(error) ?? { status: "refused", code: "request_failed" };
      }
    },
    async controlProject(action: "stop" | "start", name: string, selected: string | undefined): Promise<Outcome> {
      try {
        const { project, revision, closed } = await ownProject(name, selected);
        if (closed) return closed;
        const variant = action === "stop" ? ("suspend" as const) : ("resume" as const);
        const result = await this.submit({
          project,
          commandId: randomUUID(),
          operation: "ControlProjectLifecycle",
          input: { expectedRevision: revision, payload: { variant } },
          send: (api, commandId, input, call) =>
            api.controlProjectLifecycle(
              {
                ...input,
                commandId,
                schemaId: "urn:factory:projects:ProjectLifecycleCommand:1",
              },
              call,
            ),
        });
        if (result.status !== "applied") return result;
        return {
          ...result,
          note:
            action === "stop"
              ? "Project suspended. Its programs are stopping."
              : "Project active. Check readiness with project list.",
        };
      } catch (error) {
        return knownFailure(error) ?? unreachable(error) ?? { status: "refused", code: "request_failed" };
      }
    },
    async projectModels(name: string, selected: string | undefined): Promise<Outcome> {
      try {
        const { modelChoices: data, modelPoolWaiting } = await ownProject(name, selected);
        if (!data)
          return {
            status: "refused",
            code: "model_choices_unavailable",
            sentence: "The factory did not return model choices for this project.",
          };
        const lines = [
          ...(data.checkedAt ? [`Provider models checked at ${data.checkedAt}.`] : []),
          ...data.models.map(
            ({
              id,
              name,
              provider,
              efforts,
              unavailable,
              ineligible,
              selectedEffort,
              discoveryNotice,
              waitingEffort,
            }) => {
              const reason = unavailable ?? ineligible ?? discoveryNotice;
              return `${provider}  ${id}  ${name}  [${efforts.join(", ")}]${selectedEffort ? `  In current pool at ${selectedEffort} effort` : ""}${waitingEffort ? `  Waiting at ${waitingEffort} effort` : ""}${reason ? `  ${reason}` : ""}`;
            },
          ),
          ...data.providerProblems.map(({ provider, reason }) => `${provider}  ${reason}`),
          ...(data.legacyNotice ? [data.legacyNotice] : []),
          ...(modelPoolWaiting ? ["The model change is saved and will apply after the open tickets finish."] : []),
        ];
        return { status: "ok", data, text: lines.join("\n") || "No provider offered a model." };
      } catch (error) {
        return knownFailure(error) ?? unreachable(error) ?? { status: "refused", code: "request_failed" };
      }
    },
    /** The projects that this login opens. */
    async projects(): Promise<Outcome> {
      try {
        const { client } = await context();
        const { authorizedChoices, operations } = await instance(client);
        // The server offers this list to every login, and gives it only to the owner and their chats.
        const instanceList = operations.includes("ListInstanceProjects")
          ? await client()
              .listInstanceProjects(request)
              .catch((error: unknown) => {
                if (error instanceof ApiError && error.problem.code === "access_denied") return undefined;
                throw error;
              })
          : undefined;
        if (instanceList) {
          const { projects, acceptsProjects, closedBecause } = instanceList;
          const rows = projects.map((row) => shownProject(row, projects, closedBecause));
          const text = rows.map(({ projectId = "-", name, now }) => `${projectId}  ${JSON.stringify(name)}  ${now}`);
          if (!rows.length) text.push("This login opens no project.");
          if (closedBecause) text.push(projectClosed(closedBecause));
          const notice = await version(client, operations);
          if (notice) text.push(versionText(notice));
          return {
            status: "ok",
            data: { projects: rows, acceptsProjects, closedBecause, ...(notice && { newVersion: notice }) },
            text: text.join("\n"),
          };
        }
        const projects = await Promise.all(
          authorizedChoices.map(async (id) => {
            const { projectId, name } = await projectCapabilities(client(id));
            return { projectId, name };
          }),
        );
        const text = projects.map(({ projectId, name }) => `${projectId}  ${JSON.stringify(name)}`);
        return { status: "ok", data: { projects }, text: text.join("\n") || "This login opens no project." };
      } catch (error) {
        return knownFailure(error) ?? unreachable(error) ?? { status: "refused", code: "request_failed" };
      }
    },
    /**
     * Asks for one more project, and looks for a while what comes of it. With the `requestId` of an earlier call it asks
     * for the same request again, which the factory stores only once.
     */
    async addProject({ requestId: earlier, ...input }: ProjectRequest): Promise<Outcome> {
      const body = { ...input, requestId: earlier ?? randomUUID() };
      const { requestId } = body;
      let sent = false;
      let checked = false;
      // Whether an attempt without an answer may have stored the request already.
      let doubt = earlier !== undefined;
      try {
        const { client: makeClient } = await context();
        const { operations } = await instance(makeClient);
        if (!["RequestProject", "ListInstanceProjects"].every((operation) => operations.includes(operation)))
          throw new Refusal("operation_unavailable");
        const client = makeClient();
        // A request that the factory already has is answered even while it takes no new ones, or can't list any.
        if (!earlier) {
          const { closedBecause } = await client.listInstanceProjects(request);
          if (closedBecause)
            return { status: "refused", code: "projects_closed", sentence: projectClosed(closedBecause) };
        }
        checked = true;
        const submission = makeClient(undefined, async () => {
          sent = true;
        });
        const send = () => submission.requestProject(body, request);
        // The same request can be sent twice, so a lost answer is no reason to leave the caller in doubt.
        const { name, state, internet } = await send().catch((error: unknown) => {
          if (error instanceof ApiError || !sent) throw error;
          doubt = true;
          return send();
        });

        const { state: last, stopped, project } = await follow(client, requestId, { name, state, ...input });
        if (internet === "open" && last !== "refused") project.now += ` ${OPEN_INTERNET_NOTICE}`;
        const { now } = project;
        if (stopped) return { status: "refused", code: stopped.code, sentence: now };
        if (last !== "ready")
          return {
            status: "project_request",
            state: "pending",
            requestId,
            project,
            message: `The factory has the request. ${now}`,
          };
        const { found } = project;
        const team = found && "team" in found ? found.team : undefined;
        const summary = team ? now.replace(/^[^\n]*/, (line) => `${line} Its tickets come from ${team.name}.`) : now;
        const data = { project: { ...project, now: summary }, settled: true };
        return { status: "ok", data, text: `${project.name}: ${summary}` };
      } catch (error) {
        // The client checks the form of a request before it sends it.
        if (checked && !sent && error instanceof TypeError)
          return {
            status: "refused",
            code: "invalid_request",
            sentence:
              "Name the repository as owner/name or give its GitHub address, and check the ticket source, project name, provider IDs and any allowed host names.",
          };
        const code = error instanceof ApiError ? error.problem.code : undefined;
        const unavailable = code === "POLICY_STORE_UNAVAILABLE" || code === "login_unavailable";
        const known = knownFailure(error);
        // Without the launcher's word no project is served, so a login that was good before can't be told apart now.
        const unproven = error instanceof Refusal && error.code === "agent_login_unproven";
        // These two judge the request itself. Any other refusal of a repeat says nothing about the attempt before it.
        const judged = code === "IDEMPOTENCY_CONFLICT" || code === "invalid_request";
        if (!sent && (!doubt || (known && !unavailable && !unproven)))
          return known ?? unreachable(error) ?? { status: "refused", code: "request_failed" };
        if (sent && known && (judged || !(doubt || code === "POLICY_STORE_UNAVAILABLE"))) return known;
        const why =
          code === undefined || unavailable
            ? "It did not answer, or it takes no new projects now."
            : refusalMessage(code, env);
        return {
          status: "project_request",
          state: "unknown",
          requestId,
          message: `It is not known whether the factory has the request. ${why}`,
        };
      }
    },
    async read(
      project: string | undefined,
      operations: readonly string[],
      run: (
        scope: Awaited<ReturnType<typeof discover>> & { readonly reports: readonly AgentReport[] },
        call: CallOptions,
        binding: Awaited<ReturnType<typeof context>>["binding"],
      ) => Promise<Outcome>,
    ): Promise<Outcome> {
      const before = sends;
      try {
        const { client, binding } = await context();
        const scope = await discover(client, project, operations);
        // Each status can be read again while the item moves. Keep only the last answer's notes.
        const view = { ...scope, reports: [] as readonly AgentReport[] };
        const call = {
          ...request,
          onAgentReports(reports: readonly AgentReport[]) {
            view.reports = reports;
            onAgentReports?.(reports);
          },
        };
        return await run(view, call, binding);
      } catch (error) {
        if (error instanceof NoTerminal || error instanceof InputCancelled) throw error;
        const stopped = sends === before ? unreachable(error) : undefined;
        return knownFailure(error) ?? stopped ?? { status: "refused", code: "request_failed" };
      }
    },
    async submit<Input extends Json>(command: {
      readonly commandId: string;
      readonly project: string | undefined;
      readonly operation: string;
      /** Its receipt never says more than that it was taken in, so there is nothing to wait for. */
      readonly takenIn?: true;
      readonly dispositionMs?: number;
      /** Include the route target, preconditions and payload. The credential binding is separate. */
      readonly input: Input;
      send(client: Client, id: Receipt["commandId"], input: Input, call: CallOptions): Promise<Receipt>;
    }): Promise<Outcome> {
      const { commandId, operation, dispositionMs: timeoutMs = dispositionMs } = command;
      if (!ID.test(commandId)) return { status: "usage", message: "name a command ID" };
      if (!OPERATION.test(operation)) throw new Error("Invalid operation");
      const input = structuredClone(command.input);
      const fingerprint = digest(
        JSON.stringify(input, (_key, value: unknown) =>
          value !== null && typeof value === "object" && !Array.isArray(value)
            ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
            : value,
        ),
      );

      try {
        const { client: makeClient, store } = await context();
        const { client, project, operations } = await discover(makeClient, command.project, [operation, "GetCommand"]);
        let start: Intent["start"];
        // Older servers accept expectedRevision but ignore it. Check again at dispatch after a long confirmation.
        if (operation === "SubmitIntake" && typeof input === "object" && input && "expectedRevision" in input) {
          if (!operations.includes("GetTicket")) throw new Refusal("preview_unavailable");
          if (!isSeenStart(input)) throw new Refusal("invalid_request");
          start = input;
        }
        const intent = { commandId, operation, project, digest: fingerprint, ...(start && { start }) };
        let recorded = false;
        const submission = makeClient(project, async () => {
          await store.remember(intent);
          recorded = true;
          sends += 1;
        });
        try {
          // A repeat invocation explicitly retries this same ID and input. The server owns deduplication.
          const receipt = await command.send(submission, commandId as Receipt["commandId"], input, request);
          return command.takenIn
            ? receiptOutcome(receipt, intent)
            : await resolveReceipt(client, receipt, intent, { timeoutMs });
        } catch (error) {
          if (
            operation === "ChangeProject" &&
            error instanceof ApiError &&
            error.problem.code === "invalid_request" &&
            error.problem.title !== "Invalid request"
          )
            return { status: "refused", code: error.problem.code, commandId, sentence: error.problem.title };
          if (operation === "SubmitIntake" && error instanceof ApiError && error.problem.code === "invalid_request") {
            const { title } = error.problem;
            if (title.startsWith('Own work type "'))
              return { status: "refused", code: error.problem.code, commandId, sentence: title };
          }
          if (
            operation === "TakeOverWork" &&
            error instanceof ApiError &&
            error.problem.code === "POLICY_STORE_UNAVAILABLE" &&
            error.problem.title === TAKEOVER_DETAILS_UNAVAILABLE
          ) {
            return { status: "refused", code: error.problem.code, commandId, sentence: error.problem.title };
          }
          if (
            operation === "AnswerSuggestion" &&
            error instanceof ApiError &&
            (error.problem.code === "invalid_request" || error.problem.code === "POLICY_STORE_UNAVAILABLE") &&
            error.problem.title.endsWith(".")
          ) {
            return { status: "refused", code: error.problem.code, commandId, sentence: error.problem.title };
          }
          const failure = knownFailure(error, commandId);
          if (failure) return failure;
          if (recorded) return unknownOutcome(intent);
          return {
            status: "refused",
            code: error instanceof TypeError ? "invalid_request" : "request_failed",
            commandId,
          };
        }
      } catch (error) {
        // The inner catch handles all that follows the send, so this command was not sent.
        const failure = knownFailure(error, commandId) ?? unreachable(error);
        return failure ?? { status: "refused", code: "request_failed", commandId };
      }
    },

    async lookup(commandId: string, project: string | undefined): Promise<Outcome> {
      if (!ID.test(commandId)) return { status: "usage", message: "name a command ID" };
      try {
        const { client: makeClient, store } = await context();
        const intent = await store.lookup(commandId);
        if (!intent) return { status: "unknown", commandId, unsent: true };
        if (project !== undefined && project !== intent.project) throw new Refusal("receipt_mismatch");
        try {
          const { client } = await discover(makeClient, intent.project, ["GetCommand"]);
          const call = { signal: AbortSignal.timeout(dispositionMs) };
          const receipt = await client.getCommand(commandId, call);
          return await resolveReceipt(client, receipt, intent, call);
        } catch (error) {
          return knownFailure(error, commandId) ?? unknownOutcome(intent);
        }
      } catch (error) {
        return knownFailure(error, commandId) ?? { status: "refused", code: "request_failed", commandId };
      }
    },
  };
}

export function settingsVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "settings",
    summary: "Show effective project settings and their origins. Name one key to see what it overrides.",
    usage: "settings [key]",
    async run({ args, project }) {
      const [key] = args;
      if (args.length > 1 || key === "" || (key !== undefined && key.length > 128))
        return { status: "usage", message: `use ${PROGRAM} settings [key]` };
      return commands.read(project, ["GetEffectiveSettings"], async ({ client }, call) => {
        const data = await client.getEffectiveSettings(key === undefined ? {} : { key }, call);
        const lines = data.settings.flatMap((setting) => {
          const { origin, memberOrigins, overridden } = setting;
          const source =
            origin ??
            (memberOrigins && Object.keys(memberOrigins).length > 0 ? JSON.stringify(memberOrigins) : undefined);
          const value = "value" in setting ? JSON.stringify(setting.value) : "[redacted]";
          const first = `${setting.key} = ${value}${source ? ` (${source})` : ""}`;
          if (key === undefined || !("value" in setting)) return [first];
          if (!overridden) return [first, "  Earlier values could not be reconstructed."];
          return [
            first,
            ...overridden.map(
              ({ member, value, origin }) =>
                `  Overrode ${JSON.stringify(value)} (${origin})${member === undefined ? "" : ` for ${JSON.stringify(member)}`}`,
            ),
          ];
        });
        const empty =
          key === undefined ? "No project settings are recorded." : `No setting named ${JSON.stringify(key)}.`;
        return { status: "ok", data, text: lines.length ? lines.join("\n") : empty };
      });
    },
  };
}

export function commandVerb(commands: ReturnType<typeof createCommands>): Verb {
  return {
    name: "command",
    summary: "Find the receipt for a stored command ID.",
    run: async ({ args, project }) => {
      const [id] = args;
      if (args.length !== 1 || id === undefined) return { status: "usage", message: "name a command ID" };
      return commands.lookup(id, project);
    },
  };
}
