// The projects of the installation, and the owner's way to ask for one more. The launcher carries a request out.
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { branchDevcontainer, branchRevision } from "@acharapakha/factory-connectors/workspace-clone";
import {
  type ActorRef,
  type ClientPrincipal,
  type InstanceProjects,
  type ProjectId,
  type RequestProjectInput,
  type RequestProjectResult,
  validateChangeProjectCommand,
  validateProjectLifecycleCommand,
  validateRequestProjectInput,
} from "@acharapakha/factory-contracts";
import {
  isAllowedHost,
  type OwnerProjectFileRead,
  readOwnerProjectFile,
  sandboxNetworkOfDocument,
} from "@acharapakha/factory-features/projects/activities/host";
import {
  currentProposal,
  type ParsedProjectYaml,
  projectEnvironment,
  repositoryPath,
  summarizeProjectDocument,
} from "@acharapakha/factory-features/projects/api";
import { environmentBuildFile, parseEnvironmentBuild } from "@acharapakha/factory-features/session/activities/host";
import {
  acceptCommandAfter,
  declineCommand,
  isOwner,
  readProjectSetup,
  readProjectStatus,
  replayCommand,
  type StoredSetup,
} from "@acharapakha/factory-platform-db";
import { isChat } from "./chat-login.ts";
import { commandRequest, open, openForOwner, type Repositories, readCommand, storeCommand } from "./commands.ts";
import { type Binding, type CheckCommand, OperationProblem } from "./http.ts";
import {
  type AdditionRequest,
  type ChangeRequest,
  isChange,
  isPrivateProjectFile,
  nameOf,
  type ProjectRequest,
  type ProjectRequestFound,
  type ProjectRequestProblem,
  type ProjectRequestState,
  type ProjectSettingsChange,
  privateFolder,
  readPrivateText,
  readRequest,
  readState,
  requestKey,
  requestPaths,
  sameRequest,
  stateFor,
  store,
  storeControl,
  uuid,
} from "./project-requests.ts";
import { projectTeamNames } from "./project-team-names.ts";
import { describeTicketSettings, readTicketSettingsChange, sameTracker } from "./project-ticket-settings.ts";
import type { ProjectReadiness, Publication } from "./readiness.ts";
import type { TrackerEntry } from "./trackers.ts";

const MAX_UNFINISHED = 10;
const requestFile = /^([0-9a-f]{64})\.request\.json$/;

type Row = InstanceProjects["projects"][number];
type Closed = NonNullable<InstanceProjects["closedBecause"]>;
/** Without a state the launcher hasn't taken the request, or what it wrote can't be read. Both count as `checking`. */
type Entry<Request = ProjectRequest> = { readonly request: Request; readonly state: ProjectRequestState | undefined };

const unavailable = () => new OperationProblem("POLICY_STORE_UNAVAILABLE");
const nothing: Publication = { served: [], ready: [], names: {}, down: {}, additions: undefined };

function entryAt(folder: string, key: string): Entry | undefined {
  const paths = requestPaths(folder, key);
  const request = readRequest(paths.request);
  if (!request) return undefined;
  try {
    return { request, state: stateFor(request, readState(paths.state)) };
  } catch {
    // The launcher's log names the file.
    return { request, state: undefined };
  }
}

/** Every request in the folder, oldest first. The launcher reports a file that is no valid request and ignores it too. */
function entriesIn(folder: string): Entry[] {
  let files: string[];
  try {
    // In a folder that others can write to, no request can be read. That must not look like none.
    privateFolder(folder);
    files = readdirSync(folder).sort();
  } catch {
    throw unavailable();
  }
  const entries = files.flatMap((file) => {
    const key = requestFile.exec(file)?.[1];
    if (!key) return [];
    try {
      return entryAt(folder, key) ?? [];
    } catch {
      return [];
    }
  });
  return entries.sort((a, b) => Date.parse(a.request.since) - Date.parse(b.request.since));
}

const addition = (entry: Entry): entry is Entry<AdditionRequest> => !isChange(entry.request);
const change = (entry: Entry): entry is Entry<ChangeRequest> => isChange(entry.request);
const unfinished = ({ state }: Entry) => !state || !["ready", "down", "refused"].includes(state.state);

/** Read inside the start transaction too, so a request that survives a restart still closes admission. */
export function projectAdmissionOpen(folder: string, projectId: ProjectId) {
  try {
    return !entriesIn(folder).some(
      (entry) =>
        change(entry) &&
        entry.request.change.projectId === projectId &&
        entry.request.change.modelSelection !== undefined &&
        unfinished(entry),
    );
  } catch {
    return false;
  }
}

/** Whether a project runs is the launcher's latest word. The request only says how far its addition has come. */
function stateOf({ state }: Entry, { served, ready }: Publication) {
  if (!state || state.state === "refused") return state?.state ?? "checking";
  if (ready.includes(state.projectId)) return "ready";
  // A project is served shortly before its request says that it starts.
  if ((state.state === "checking" || state.state === "setting_up") && served.includes(state.projectId))
    return "starting";
  return state.state === "ready" ? "down" : state.state;
}

/**
 * Every served project and every request once, joined by the project's ID: clients refuse a list that names an ID twice.
 * The newest request that isn't refused keeps the ID. An older one with the same ID counts as unread.
 */
function joined(
  entries: readonly Entry<AdditionRequest>[],
  served: readonly ProjectId[],
): { id?: ProjectId; entry?: Entry<AdditionRequest> | undefined }[] {
  const holders = new Map<ProjectId, Entry<AdditionRequest>>();
  for (const entry of entries)
    if (entry.state && entry.state.state !== "refused") holders.set(entry.state.projectId, entry);
  const others = entries.flatMap((entry) => {
    const { request, state } = entry;
    if (!state || state.state === "refused") return [{ entry }];
    if (holders.get(state.projectId) !== entry) return [{ entry: { request, state: undefined } }];
    return served.includes(state.projectId) ? [] : [{ entry }];
  });
  return [...served.map((id) => ({ id, entry: holders.get(id) })), ...others];
}

/** The change of each project that is under way, or else the newest that wasn't refused. */
function lastChanges(entries: readonly Entry<ChangeRequest>[]) {
  const changes = new Map<ProjectId, Entry<ChangeRequest>>();
  for (const entry of entries) {
    const { projectId } = entry.request.change;
    const held = changes.get(projectId);
    if (
      entry.state?.state !== "refused" &&
      (!(held && unfinished(held)) || (held?.state?.modelWaiting && entry.state?.modelWaiting))
    )
      changes.set(projectId, entry);
  }
  return changes;
}

/** A refusal names another project, or a ticket, only to a login that can open the project. The name asked for is the caller's own word. */
function problemOf(
  { step, code, matches, missingRoles, subject, subjectId, ticket }: ProjectRequestProblem,
  name: string,
  visible: readonly ProjectId[],
  changed?: ProjectId,
): NonNullable<Row["problem"]> {
  const named = code === "name_in_use" ? name : subjectId && visible.includes(subjectId) ? subject : undefined;
  return {
    step,
    code,
    ...(named !== undefined && { subject: named }),
    ...(ticket && changed && visible.includes(changed) && { ticket }),
    ...(matches && { matches: matches.map(({ key, name }) => ({ key, name })) }),
    ...(missingRoles && { missingRoles: [...missingRoles] }),
  };
}

function foundOf(found: ProjectRequestFound): NonNullable<Row["found"]> {
  const { repository, account, baseBranch, team, profile, model, effort, workType, skippedPaths } = found;
  return {
    repository,
    account,
    baseBranch,
    team: { key: team.key, name: team.name },
    profile,
    model,
    effort,
    workType,
    allowedHosts: [],
    ...(found.approvedHosts && { approvedHosts: [...found.approvedHosts] }),
    skippedPaths: [...skippedPaths],
    ...(found.packageHosts && { packageHosts: [...found.packageHosts] }),
    ...(found.questionNotice && { questionNotice: found.questionNotice }),
  };
}

function replacement(text: string): Pick<ProjectSettingsChange, "environment" | "approveSetup"> {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch {
    throw new OperationProblem("invalid_request", "Write environment as a mapping.");
  }
  if (input === null) return { environment: null };
  if (
    input &&
    typeof input === "object" &&
    "approveSetup" in input &&
    Object.keys(input).length === 1 &&
    typeof input.approveSetup === "string" &&
    input.approveSetup.trim()
  )
    return { approveSetup: input.approveSetup };
  const environment = projectEnvironment(input);
  if (!environment || typeof environment === "string") throw new OperationProblem("invalid_request", environment);
  return { environment };
}

export function instanceProjects({
  data,
  tree,
  owner,
  readiness,
  folder,
  legacyAllowedHosts,
  ownsInstance,
  listProjects,
  db,
  bootId,
  modelChoices,
  trackers = [],
  teamReader,
  teamSignal,
}: {
  readonly teamSignal?: AbortSignal;
  readonly trackers?: readonly TrackerEntry[];
  readonly teamReader?: (projectId: string, entry: TrackerEntry) => TrackerEntry["readTeams"];
  readonly modelChoices?: (
    source: string | ParsedProjectYaml,
    projectId: ProjectId,
    installed?: NonNullable<StoredSetup["snapshot"]>["values"],
  ) => Promise<Row["modelChoices"]>;
  readonly data?: string | undefined;
  readonly tree?: Parameters<typeof branchDevcontainer>[2];
  readonly db?: Repositories;
  readonly bootId?: string | undefined;
  /** Asked each time, because the first login can come after the start. */
  readonly owner: () => Promise<ActorRef | undefined>;
  readonly readiness: Pick<ProjectReadiness, "publication" | "launcherGone">;
  /** Where the launcher looks for requests. Without it nobody carries one out. */
  readonly folder: string | undefined;
  readonly legacyAllowedHosts?: string | undefined;
  readonly ownsInstance: (who: ActorRef | ClientPrincipal) => Promise<boolean>;
  /** The served projects this caller can open. */
  readonly listProjects: (caller: ClientPrincipal) => Promise<readonly ProjectId[]>;
}): readonly Binding[] {
  const describeProjectTeams = projectTeamNames(data, teamSignal);
  const legacyHosts = (() => {
    if (legacyAllowedHosts === undefined) return [];
    const hosts = legacyAllowedHosts.split(",").flatMap((host) => host.trim() || []);
    return hosts.every(isAllowedHost) ? hosts : undefined;
  })();
  const proposal = (projectId: string) =>
    data ? readPrivateText(join(data, projectId, "host", "setup.dockerfile"), 10240) : undefined;

  /** The owner in person, or a chat of theirs. A chat can't open the installation, so its owner must own it. */
  async function mayAsk(caller: ClientPrincipal) {
    if (!isChat(caller)) return caller.verifiedOwnerChannel && (await ownsInstance(caller));
    const { onBehalfOf, instanceId } = caller.actor;
    const person = await owner();
    if (!person || onBehalfOf !== person.actorId || instanceId !== person.instanceId) return false;
    return ownsInstance(person);
  }

  function closedBecause(publication: Publication | undefined): Closed | undefined {
    if (!folder || readiness.launcherGone()) return "launcher_gone";
    // A launcher that doesn't publish this field carries out no requests.
    const additions = publication?.additions ?? { open: false, because: "restart_needed" };
    return additions.open ? undefined : additions.because;
  }

  const control: Binding[1] = async (caller, input, params, _stepUp, check, _clean, checkLogin) => {
    if (!db || isChat(caller) || !caller.verifiedOwnerChannel || !(await ownsInstance(caller))) return;
    const context = await openForOwner(db, caller, params.projectId);
    if (!context) return;
    const { projectId } = context;
    const command = readCommand(input);
    const { payload, commandId, expectedRevision } = command;
    if (
      !expectedRevision ||
      !validateProjectLifecycleCommand(payload) ||
      (payload.variant !== "suspend" && payload.variant !== "resume")
    )
      throw new OperationProblem("invalid_request");
    await check?.();
    const { variant } = payload;
    const request = commandRequest("ControlProjectLifecycle", projectId, command, { variant }, "api");
    const receipt = () => storeCommand(replayCommand(context, request).then((value) => value ?? null));
    const prior = await receipt();
    await checkLogin?.();
    if (prior) return prior;
    if (!folder || !bootId || closedBecause(readiness.publication())) throw unavailable();
    const file = await storeControl(folder, {
      projectId,
      bootId,
      instanceId: caller.actor.instanceId,
      channel: caller.channel,
      commandId,
      expectedRevision,
      variant,
    }).catch(() => undefined);
    if (!file) throw unavailable();
    if (file === "conflict") throw new OperationProblem("IDEMPOTENCY_CONFLICT");
    // A long addition may still own the queue. Never claim a refusal when the outcome is unknown.
    const until = Date.now() + 20_000;
    // The launcher keeps the file until the programs run, but the answer is stored long before.
    let result: Awaited<ReturnType<typeof receipt>>;
    for (;;) {
      const last = !existsSync(file) || Date.now() >= until || readiness.launcherGone();
      result = await receipt();
      if (result || last) break;
      await pause(200);
    }
    await checkLogin?.();
    if (result) return result;
    if (existsSync(file)) throw new Error("Lifecycle command has no answer yet");
    throw unavailable();
  };

  function answer(entry: Entry): RequestProjectResult {
    const { requestId, name, since, internet = "listed" } = entry.request;
    const publication = readiness.publication();
    const state = stateOf(entry, publication ?? nothing);
    // Without the launcher's word the project may be running, even if the launcher itself has died.
    if (state === "down" && !publication) throw unavailable();
    return { requestId, name, state, since: entry.state?.since ?? since, internet };
  }

  async function keep(
    folder: string,
    caller: ClientPrincipal,
    input: RequestProjectInput,
    name: string,
    internet: "open" | "listed",
    checkLogin: CheckCommand | undefined,
  ) {
    const { requestId, ...details } = input;
    const identity = { instanceId: caller.actor.instanceId, principalScopeId: caller.principalScopeId, requestId };
    // The login may have ended while the request was checked or stood in line.
    await checkLogin?.();
    const known = entryAt(folder, requestKey(identity));
    if (known) {
      if (!sameRequest(known.request, { ...identity, ...details, name, since: known.request.since }))
        throw new OperationProblem("IDEMPOTENCY_CONFLICT");
      return answer(known);
    }
    if (closedBecause(readiness.publication())) throw unavailable();
    if (entriesIn(folder).filter(unfinished).length >= MAX_UNFINISHED) throw unavailable();
    const since = new Date().toISOString();
    const { status, request } = await store(folder, { ...identity, ...details, name, since, internet });
    if (status === "conflict") throw new OperationProblem("IDEMPOTENCY_CONFLICT");
    return answer({ request, state: undefined });
  }

  /** One at a time, so that requests that come at once can't pass the limit together. */
  let last: Promise<unknown> = Promise.resolve();
  const request: Binding[1] = async (caller, input, _params, _stepUp, check, _cleanResult, checkLogin) => {
    if (!(await mayAsk(caller))) return undefined;
    await check?.();
    if (!validateRequestProjectInput(input)) throw new OperationProblem("invalid_request");
    const mayGrantHosts = caller.verifiedOwnerChannel && !isChat(caller);
    if (input.allowedHosts !== undefined && !mayGrantHosts) return undefined;
    const internet = mayGrantHosts && input.allowedHosts === undefined ? "open" : "listed";
    const name = input.name ?? nameOf(input.repository);
    if (!name) throw new OperationProblem("invalid_request");
    if (!folder) throw unavailable();
    const next = last.then(() => keep(folder, caller, input, name, internet, checkLogin));
    last = next.catch(() => {});
    return next.catch((error: unknown) => {
      // What the file system says can name a private path.
      throw error instanceof OperationProblem ? error : unavailable();
    });
  };

  /** What came of a change is in the list. The receipt says only that the launcher will find it, also after a crash. */
  const ask: Binding[1] = async (caller, input, params, _stepUp, check, clean, checkLogin) => {
    if (!db || isChat(caller) || !caller.verifiedOwnerChannel || !(await ownsInstance(caller))) return;
    const context = await openForOwner(db, caller, params.projectId);
    const { instanceId } = caller.actor;
    const { principalScopeId } = caller;
    if (!context) {
      // Its own setup closes a project for minutes. A repeat must not look like a project that is gone.
      const own = ({ request }: Entry) =>
        isChange(request) &&
        request.change.projectId === params.projectId &&
        request.instanceId === instanceId &&
        request.principalScopeId === principalScopeId;
      if (folder && entriesIn(folder).some((entry) => own(entry) && unfinished(entry))) throw unavailable();
      return;
    }
    const { projectId } = context;
    const command = readCommand(input);
    const { payload, commandId, expectedRevision } = command;
    if (!expectedRevision || !uuid(commandId) || !validateChangeProjectCommand(payload) || !Object.keys(payload).length)
      throw new OperationProblem("invalid_request");
    if (payload.modelSelection !== undefined && Object.keys(payload).length !== 1)
      throw new OperationProblem("invalid_request");
    await check?.();
    const { environment: text, ...settings } = payload;
    const edit = text === undefined ? {} : replacement(text);
    const environment = edit.environment ?? edit.approveSetup;
    if (environment && !(await clean?.(environment))) throw new OperationProblem("quarantined");
    const request = commandRequest("ChangeProject", projectId, command, { ...payload }, "api");
    const receipt = () => storeCommand(replayCommand(context, request).then((value) => value ?? null));
    const prior = await receipt();
    await checkLogin?.();
    if (prior) return prior;
    if (!folder) throw unavailable();

    const keep = async () => {
      // Another command with this ID can have been answered while this one stood in line.
      const answered = await receipt();
      await checkLogin?.();
      if (answered) return answered;
      // The command's ID is taken before `keep` runs, so a command that is refused for its ID leaves no request. The
      // receipt counts once the transaction ends, so never before the request is there.
      const accept = (keep = async () => {}) =>
        storeCommand(acceptCommandAfter(context, request, async () => void (await keep())));
      const decline = (code: "invalid_request" | "stale_revision") =>
        storeCommand(declineCommand(context, request, { code, recovery: { variant: "none" } }));
      const identity = { instanceId, principalScopeId, requestId: commandId };
      const wanted = {
        ...identity,
        change: { projectId, expectedRevision, ...settings, ...edit },
      };
      const known = entryAt(folder, requestKey(identity))?.request;
      if (known) {
        // The last attempt ended before its receipt was stored.
        const { name, since } = known;
        if (!sameRequest(known, { ...wanted, name, since })) throw new OperationProblem("IDEMPOTENCY_CONFLICT");
        return accept();
      }
      const publication = readiness.publication();
      const waiting = entriesIn(folder).filter(unfinished);
      if (closedBecause(publication) || !publication?.served.includes(projectId) || waiting.length >= MAX_UNFINISHED)
        throw unavailable();
      const status = await readProjectStatus(context);
      if (!status) throw unavailable();
      if (status.suspended) return decline("invalid_request");
      // An earlier change that isn't over will leave other settings than the caller has seen.
      const overtaken = waiting.some(
        (entry) =>
          change(entry) &&
          entry.request.change.projectId === projectId &&
          !(payload.modelSelection !== undefined && entry.state?.modelWaiting),
      );
      if (overtaken || status.revision !== expectedRevision) return decline("stale_revision");
      if (edit.approveSetup && proposal(projectId) !== edit.approveSetup) return decline("stale_revision");
      const name = publication.names[projectId] ?? `project-${projectId}`;
      const since = new Date(
        Math.max(Date.now(), ...waiting.map(({ request }) => Date.parse(request.since) + 1)),
      ).toISOString();
      return accept(async () => {
        const { status: stored } = await store(folder, { ...wanted, name, since });
        if (stored === "conflict") throw new OperationProblem("IDEMPOTENCY_CONFLICT");
      });
    };
    const next = last.then(keep);
    last = next.catch(() => {});
    return next.catch((error: unknown) => {
      throw error instanceof OperationProblem ? error : unavailable();
    });
  };

  /** Names neither a repository nor a team: the project's file knows its teams only by their IDs. */
  function changeRow(
    caller: ClientPrincipal,
    { request, state }: Entry<ChangeRequest>,
    visible: readonly ProjectId[],
  ): Row {
    const own = request.principalScopeId === caller.principalScopeId;
    const { problem } = state?.state === "refused" ? state : {};
    // A change that has ended leaves only its ID: the state is the project's own again.
    const going = !state || unfinished({ request, state }) || state.state === "refused";
    return {
      name: request.name,
      ...(own && { requestId: request.requestId }),
      // A refusal is shown only to its own caller, who sent this ID, or to one who can open the project.
      ...(going && { changeOf: request.change.projectId }),
      state: state?.state ?? "checking",
      ...(state && { since: state.since }),
      ...(state?.modelWaiting && { modelPoolWaiting: true }),
      // Why the project goes back while it still does so isn't its answer yet.
      ...(problem && { problem: problemOf(problem, request.name, visible, request.change.projectId) }),
    };
  }

  function rowOf(
    caller: ClientPrincipal,
    entry: Entry<AdditionRequest>,
    publication: Publication,
    visible: readonly ProjectId[],
  ): Row {
    const { request, state } = entry;
    const current = stateOf(entry, publication);
    const { found, problem } = state ?? {};
    return {
      name: request.name,
      repository: request.repository,
      linearTeam: request.linearTeam,
      ...(request.principalScopeId === caller.principalScopeId && { requestId: request.requestId }),
      // A later request may take over the ID of a refused one.
      ...(state && current !== "refused" && { projectId: state.projectId }),
      state: current,
      ...(state?.state === current && { since: state.since }),
      // It holds the first project's protections, profile and account. A chat needs none of that to go on.
      ...(found && !isChat(caller) && { found: foundOf(found) }),
      ...(problem &&
        state?.state === current && {
          problem: {
            ...problemOf(problem, request.name, visible),
            ...(!isChat(caller) && problem.missingHosts && { missingHosts: [...problem.missingHosts] }),
          },
        }),
    };
  }

  const list: Binding[1] = async (
    caller,
    _input,
    _params,
    _step,
    _check,
    clean,
    checkLogin,
  ): Promise<InstanceProjects | undefined> => {
    if (!(await mayAsk(caller))) return undefined;
    // The launcher publishes a project before its request says so. Read later, a request would be ahead of what runs.
    const entries = folder
      ? entriesIn(folder).filter(({ request }) => request.instanceId === caller.actor.instanceId)
      : [];
    const asked = entries.filter(change);
    const changes = lastChanges(asked);
    const changing = (id: ProjectId) => {
      const entry = changes.get(id);
      return entry && unfinished(entry) ? entry : undefined;
    };
    const publication = readiness.publication();
    // Asked second, so that a project served in between isn't taken for one the caller can't open.
    const visible = await listProjects(caller);
    const because = closedBecause(publication);
    // Without the launcher's word nothing is known to run. Only a launcher that is gone explains that by itself.
    if (!publication && because !== "launcher_gone") throw unavailable();
    const current = publication ?? nothing;
    // The chats act for the owner, who therefore sees what each of them asked for. A chat sees only its own requests.
    const shown = ({ request }: Entry) => !isChat(caller) || request.principalScopeId === caller.principalScopeId;
    const projects = joined(entries.filter(addition), current.served).flatMap(({ id, entry }): Row[] => {
      const added = entry && shown(entry) ? rowOf(caller, entry, current, visible) : undefined;
      if (id === undefined) return added ? [added] : [];
      const now = changing(id);
      const last = changes.get(id);
      // Setup closes the project for a while, also to the one who asked for the change.
      if (!visible.includes(id) && !(now && now.request.principalScopeId === caller.principalScopeId)) return [];
      // While somebody else changes the project, its state says nothing about the caller's own addition.
      const request = last && shown(last) ? changeRow(caller, last, visible) : now ? { changeOf: id } : added;
      const runs = entry ? stateOf(entry, current) : current.ready.includes(id) ? "ready" : "down";
      const state = now ? (now.state?.state ?? "checking") : runs;
      return [{ ...request, name: current.names[id] ?? `project-${id}`, projectId: id, state }];
    });
    for (const entry of asked)
      if (entry.state?.state === "refused" && shown(entry)) {
        const own = entry.request.principalScopeId === caller.principalScopeId;
        if (own || visible.includes(entry.request.change.projectId)) projects.push(changeRow(caller, entry, visible));
      }
    const closed = new Set<Row>();
    const teamSettings: Promise<void>[] = [];
    const openedFiles = new Map<string, Promise<OwnerProjectFileRead>>();
    const openProjectFile = (path: string) => {
      let pending = openedFiles.get(path);
      if (!pending) {
        pending = (async () => {
          try {
            privateFolder(dirname(path));
          } catch (error) {
            return error && typeof error === "object" && "code" in error && error.code === "ENOENT"
              ? ({ state: "missing" } as const)
              : ({ state: "unreadable" } as const);
          }
          return readOwnerProjectFile(path);
        })();
        openedFiles.set(path, pending);
      }
      return pending;
    };
    for (const project of projects) {
      if (!project.projectId || !current.served.includes(project.projectId)) continue;
      const { projectId } = project;
      let owner = !db;
      let setup: Awaited<ReturnType<typeof readProjectSetup>>;
      if (db) {
        // Setup of a change can close the project at any moment, also between these two.
        const status = await open(db, caller, projectId)
          .then(async (context) => {
            if (!context) return;
            owner = isOwner(context);
            const status = await readProjectStatus(context);
            if (
              status &&
              owner &&
              !isChat(caller) &&
              visible.includes(projectId) &&
              (!changing(projectId) || changing(projectId)?.state?.modelWaiting)
            )
              setup = await readProjectSetup(context);
            return status;
          })
          .catch((error: unknown) => {
            if (!changing(projectId)) throw error;
          });
        const going = status ? undefined : changing(projectId);
        if (going) {
          // Closed since the list began. From now on only the one who asked for the change may see it.
          if (going.request.principalScopeId !== caller.principalScopeId) closed.add(project);
          continue;
        }
        if (!status) throw unavailable();
        project.revision = status.revision;
        if (status.suspended) {
          project.state = "paused";
          delete project.changeOf;
          delete project.problem;
          delete project.since;
        }
      }
      const activeChange = changing(projectId);
      const pendingModels = activeChange?.state?.modelWaiting ? activeChange.request.change.modelSelection : undefined;
      if (!owner || isChat(caller) || !visible.includes(projectId)) continue;
      // The launcher keeps the legacy file alongside projects/ and project-requests/.
      let chosen:
        | {
            readonly read: OwnerProjectFileRead;
            readonly path: string;
            readonly kind: "legacy" | "named";
            readonly fallback: readonly string[] | undefined;
          }
        | undefined;
      if (folder) {
        const home = dirname(folder);
        const legacyPath = join(home, "project.yaml");
        const namedPath = join(home, "projects", `${project.name}.yaml`);
        if (project.name === "factory") {
          const legacy = await openProjectFile(legacyPath);
          if (legacy.state === "read" && legacy.projectId === projectId) {
            chosen = { read: legacy, path: legacyPath, kind: "legacy", fallback: legacyHosts };
          } else {
            const named = await openProjectFile(namedPath);
            chosen =
              named.state === "read" && named.projectId === projectId
                ? { read: named, path: namedPath, kind: "named", fallback: [] }
                : legacy.state !== "missing"
                  ? { read: legacy, path: legacyPath, kind: "legacy", fallback: legacyHosts }
                  : { read: named, path: namedPath, kind: "named", fallback: [] };
          }
        } else {
          chosen = { read: await openProjectFile(namedPath), path: namedPath, kind: "named", fallback: [] };
        }
      }
      if (chosen) {
        try {
          const { hosts } = sandboxNetworkOfDocument(chosen.read, projectId, chosen.fallback);
          project.network =
            hosts === "any" ? { internet: "open" } : { internet: "listed", allowedHosts: [...new Set(hosts)] };
        } catch {
          // Omitted when the sandbox file reader refuses the file.
        }
      }
      if (activeChange && pendingModels === undefined) continue;
      const down = project.state === "down" ? current.down[projectId] : undefined;
      if (down) {
        const { notice, output } = down;
        const whole = output ? `${notice}: ${output}` : notice;
        if (await clean?.(whole)) project.downReason = whole;
        else {
          console.error(`Withheld why project ${projectId} is down because the text did not pass the scan.`);
          // Whether the factory still tries, and which program ended how, must not go with it.
          if (output && (await clean?.(notice)))
            project.downReason = `${notice}. What it said is withheld because it did not pass the secret scan.`;
        }
      }
      let savedAt: string | undefined;
      let parsedFile: ReturnType<typeof summarizeProjectDocument>;
      if (chosen && chosen.read.state !== "missing") {
        try {
          if (chosen.read.state !== "read" || !isPrivateProjectFile(chosen.path, chosen.read.stat, chosen.kind))
            throw new Error("Unsafe project request record.");
          savedAt = chosen.read.stat.mtime.toISOString();
          parsedFile = summarizeProjectDocument(chosen.read.doc, chosen.read.lines, projectId);
        } catch {
          console.error(`Could not read the file of project ${projectId}.`);
        }
      }
      const next = setup && !setup.failedStep ? parsedFile?.ticketSettings : undefined;
      if (setup && !setup.failedStep) {
        const origins = {};
        if (folder) {
          for (const { request, state } of asked) {
            if (
              request.change.projectId !== projectId ||
              !state?.draftDigest ||
              (state.state !== "ready" && state.state !== "down")
            )
              continue;
            const { settings } = requestPaths(folder, requestKey(request));
            Object.assign(origins, readTicketSettingsChange(settings, state.draftDigest));
          }
        }
        const tracker = setup.setup.configuration.connectors.find(({ port }) => port === "work-source");
        const values = { ...setup.setup, tracker };
        const installed = describeTicketSettings(values, undefined, origins);
        if (await clean?.(installed)) {
          const pending =
            next && (await clean?.({ allowedTeamIds: next.allowedTeamIds, workType: next.workType }))
              ? next
              : undefined;
          const settings = pending ? describeTicketSettings(values, pending, origins) : installed;
          const {
            current: { value: ids },
            next: nextIds,
          } = settings.allowedTeamIds;
          const scanName = async (name: string, background?: boolean) => clean?.(name, background);
          const shared = nextIds && sameTracker(tracker, pending?.tracker);
          const reader = (entry: TrackerEntry) => teamReader?.(projectId, entry);
          teamSettings.push(
            Promise.all([
              describeProjectTeams(
                trackers,
                tracker,
                shared ? [...new Set([...ids, ...nextIds])] : ids,
                scanName,
                reader,
              ),
              nextIds && !shared
                ? describeProjectTeams(trackers, pending?.tracker, nextIds, scanName, reader)
                : undefined,
            ]).then(([currentTeams, separateNext]) => {
              const byId = new Map(currentTeams.map((team) => [team.id, team]));
              const ordered = (ids: string[]) => ids.map((id) => byId.get(id) ?? { id });
              const current = ordered(ids);
              const nextTeams = nextIds && (separateNext ?? ordered(nextIds));
              const missing = [...current, ...(nextTeams ?? [])].some(({ name }) => name === undefined);
              project.settings = {
                ...settings,
                teams: {
                  current,
                  ...(nextTeams && { next: nextTeams }),
                  ...(missing && { notice: "Some team names could not be read. Those teams are shown by ID." }),
                },
              };
            }),
          );
        }
      }
      if (parsedFile && modelChoices && project.state !== "paused") {
        const choices = await modelChoices(parsedFile.yaml, projectId, setup?.snapshot?.values).catch(() => undefined);
        if (choices) {
          const pending =
            pendingModels === undefined
              ? choices
              : {
                  ...choices,
                  models: [
                    ...choices.models.map((model) => {
                      const waiting = pendingModels?.find((p) => p.provider === model.provider && p.model === model.id);
                      return waiting ? { ...model, waitingEffort: waiting.effort } : model;
                    }),
                    ...(pendingModels ?? [])
                      .filter(
                        ({ provider, model }) =>
                          !choices.models.some((choice) => choice.provider === provider && choice.id === model),
                      )
                      .map(({ provider, model, effort }) => ({
                        provider,
                        id: model,
                        name: model,
                        efforts: [effort],
                        waitingEffort: effort,
                        ineligible: "This model is outside the project's current pool.",
                      })),
                  ],
                };
          // Discovery supplies a factory-generated timestamp. Scan the provider and project text.
          const { checkedAt, ...modelText } = pending;
          if (await clean?.(modelText)) project.modelChoices = { ...modelText, ...(checkedAt && { checkedAt }) };
        }
      }
      try {
        const file = parsedFile?.environment;
        if (!file) continue;
        const { environment, repository, revision } = file;
        if (data && savedAt && revision) {
          const statusPath = join(data, projectId, "host", environmentBuildFile);
          let status: Row["environmentBuild"];
          try {
            const raw = readPrivateText(statusPath, 128 * 1024);
            const record = raw && parseEnvironmentBuild(raw, revision);
            if (record && repository) {
              const mirror = repositoryPath(data, projectId, repository.repoId);
              if (
                !record.baseRevision ||
                record.baseRevision ===
                  (await branchRevision(mirror, repository.baseRef, undefined, tree).catch(() => undefined))
              )
                status = record.status;
            }
          } catch {
            console.error(`Could not read the environment build status of project ${projectId}.`);
          }
          if (status?.state === "building" && (project.state === "down" || project.state === "paused"))
            status = undefined;
          if (status?.untrustedOutput !== undefined && !(await clean?.(status.untrustedOutput)))
            delete status.untrustedOutput;
          project.environmentBuild = status ?? { state: "not_built", since: savedAt };
        }
        if (environment) {
          if (await clean?.(environment)) {
            project.environment = JSON.stringify(environment);
            const proposedInstructions = environment.tools && currentProposal(environment, proposal(projectId));
            if (proposedInstructions && (await clean?.(proposedInstructions)))
              project.environment = JSON.stringify({ ...environment, proposedInstructions });
          } else console.error(`Withheld the environment of project ${projectId} because it did not pass the scan.`);
          continue;
        }
        project.environment = "null";
        if (!data || !repository) continue;
        const path = repositoryPath(data, projectId, repository.repoId);
        const found = await branchDevcontainer(path, repository.baseRef, tree);
        if (found) project.proposedDevcontainer = found;
      } catch {
        console.error(`Could not read the environment or target branch of project ${projectId}.`);
      }
    }
    await Promise.all(teamSettings);
    if (projects.some(({ modelChoices, settings, network }) => modelChoices || settings?.teams || network))
      await checkLogin?.();
    return {
      acceptsProjects: because === undefined,
      ...(because && { closedBecause: because }),
      projects: projects.filter((project) => !closed.has(project)),
    };
  };

  return [
    ["ControlProjectLifecycle", control],
    ["ChangeProject", ask],
    ["RequestProject", request],
    ["ListInstanceProjects", list],
  ];
}
