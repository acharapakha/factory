// The projects of the installation, and the owner's way to ask for one more. The launcher carries a request out.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
  type ActorRef,
  type ClientPrincipal,
  type InstanceProjects,
  type ProjectId,
  type RequestProjectInput,
  type RequestProjectResult,
  validateRequestProjectInput,
} from "@acharapakha/factory-contracts";
import { isChat } from "./chat-login.ts";
import { type Binding, type CheckCommand, OperationProblem } from "./http.ts";
import {
  nameOf,
  type ProjectRequest,
  type ProjectRequestProblem,
  type ProjectRequestState,
  readHold,
  readRequest,
  readState,
  requestKey,
  requestPaths,
  store,
} from "./project-requests.ts";
import type { ProjectReadiness, Publication } from "./readiness.ts";

const MAX_UNFINISHED = 10;
const requestFile = /^([0-9a-f]{64})\.request\.json$/;

type Row = InstanceProjects["projects"][number];
type Closed = NonNullable<InstanceProjects["closedBecause"]>;
/** Without a state the launcher hasn't taken the request, or what it wrote can't be read. Both count as `checking`. */
type Entry = { readonly request: ProjectRequest; readonly state: ProjectRequestState | undefined };

const unavailable = () => new OperationProblem("POLICY_STORE_UNAVAILABLE");
const nothing: Publication = { served: [], ready: [], names: {}, additions: undefined };

function entryAt(folder: string, key: string): Entry | undefined {
  const paths = requestPaths(folder, key);
  const request = readRequest(paths.request);
  if (!request) return undefined;
  try {
    return { request, state: readState(paths.state) };
  } catch {
    // The launcher's log names the file.
    return { request, state: undefined };
  }
}

/** Every request in the folder, oldest first. The launcher reports a file that is no valid request and ignores it too. */
function entriesIn(folder: string): Entry[] {
  let files: string[];
  try {
    files = readdirSync(folder);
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

const unfinished = ({ state }: Entry) => !state || !["ready", "down", "refused"].includes(state.state);

/** Whether a project runs is the launcher's latest word. The request only says how far its addition has come. */
function stateOf({ state }: Entry, { served, ready }: Publication) {
  if (!state || state.state === "refused") return state?.state ?? "checking";
  if (ready.includes(state.projectId)) return "ready";
  // A project is served shortly before its request says that it starts.
  if (state.state === "setting_up" && served.includes(state.projectId)) return "starting";
  return state.state === "ready" ? "down" : state.state;
}

const problemOf = ({ matches, ...problem }: ProjectRequestProblem): NonNullable<Row["problem"]> => ({
  ...problem,
  ...(matches && { matches: [...matches] }),
});

export function instanceProjects({
  owner,
  readiness,
  folder,
  ownsInstance,
  listProjects,
}: {
  readonly owner: ActorRef;
  readonly readiness: Pick<ProjectReadiness, "publication" | "launcherGone">;
  /** Where the launcher looks for requests. Without it nobody carries one out. */
  readonly folder: string | undefined;
  readonly ownsInstance: (who: ActorRef | ClientPrincipal) => Promise<boolean>;
  /** The served projects this caller can open. */
  readonly listProjects: (caller: ClientPrincipal) => Promise<readonly ProjectId[]>;
}): readonly Binding[] {
  /** The owner in person, or a chat of theirs. A chat can't open the installation, so its owner must own it. */
  async function mayAsk(caller: ClientPrincipal) {
    if (!isChat(caller)) return caller.verifiedOwnerChannel && (await ownsInstance(caller));
    const { onBehalfOf, instanceId } = caller.actor;
    return onBehalfOf === owner.actorId && instanceId === owner.instanceId && (await ownsInstance(owner));
  }

  function closedBecause(publication: Publication | undefined): Closed | undefined {
    if (!folder || readiness.launcherGone()) return "launcher_gone";
    try {
      // The launcher publishes a hold a moment after the update or backup has written it.
      if (readHold(join(folder, "hold.json"))) return "maintenance";
    } catch {
      return "maintenance";
    }
    // A launcher that doesn't publish this field carries out no requests.
    const additions = publication?.additions ?? { open: false, because: "restart_needed" };
    return additions.open ? undefined : additions.because;
  }

  function answer(entry: Entry): RequestProjectResult {
    const { requestId, name, since } = entry.request;
    const state = stateOf(entry, readiness.publication() ?? nothing);
    return { requestId, name, state, since: entry.state?.since ?? since };
  }

  async function keep(
    folder: string,
    caller: ClientPrincipal,
    input: RequestProjectInput,
    name: string,
    checkLogin: CheckCommand | undefined,
  ) {
    const { requestId, repository, linearTeam } = input;
    const identity = { instanceId: caller.actor.instanceId, principalScopeId: caller.principalScopeId, requestId };
    const known = entryAt(folder, requestKey(identity));
    if (known) {
      const { request } = known;
      if (request.repository !== repository || request.linearTeam !== linearTeam || request.name !== name)
        throw new OperationProblem("IDEMPOTENCY_CONFLICT");
      return answer(known);
    }
    // The login may have ended while the request was checked or stood in line.
    await checkLogin?.();
    if (closedBecause(readiness.publication())) throw unavailable();
    if (entriesIn(folder).filter(unfinished).length >= MAX_UNFINISHED) throw unavailable();
    const since = new Date().toISOString();
    const { status, request } = await store(folder, { ...identity, repository, linearTeam, name, since });
    if (status === "conflict") throw new OperationProblem("IDEMPOTENCY_CONFLICT");
    return answer({ request, state: undefined });
  }

  /** One at a time, so that requests that come at once can't pass the limit together. */
  let last: Promise<unknown> = Promise.resolve();
  const request: Binding[1] = async (caller, input, _params, _stepUp, check, _cleanResult, checkLogin) => {
    if (!(await mayAsk(caller))) return undefined;
    await check?.();
    if (!validateRequestProjectInput(input)) throw new OperationProblem("invalid_request");
    const name = input.name ?? nameOf(input.repository);
    if (!name) throw new OperationProblem("invalid_request");
    if (!folder) throw unavailable();
    const next = last.then(() => keep(folder, caller, input, name, checkLogin));
    last = next.catch(() => {});
    return next.catch((error: unknown) => {
      // What the file system says can name a private path.
      throw error instanceof OperationProblem ? error : unavailable();
    });
  };

  function rowOf(caller: ClientPrincipal, entry: Entry, publication: Publication): Row {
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
      ...(found && { found: { ...found, allowedHosts: [], skippedPaths: [...found.skippedPaths] } }),
      ...(problem && state?.state === current && { problem: problemOf(problem) }),
    };
  }

  const list: Binding[1] = async (caller): Promise<InstanceProjects | undefined> => {
    if (!(await mayAsk(caller))) return undefined;
    const visible = await listProjects(caller);
    const publication = readiness.publication();
    const because = closedBecause(publication);
    // Without the launcher's word nothing is known to run. Only a launcher that is gone explains that by itself.
    if (!publication && because !== "launcher_gone") throw unavailable();
    const current = publication ?? nothing;
    const entries = folder
      ? entriesIn(folder).filter(({ request }) => request.instanceId === caller.actor.instanceId)
      : [];
    // The chats act for the owner, who therefore sees what each of them asked for. A chat sees only its own requests.
    const shown = ({ request }: Entry) => !isChat(caller) || request.principalScopeId === caller.principalScopeId;
    const added = new Set<Entry>();
    const projects = current.served
      .filter((id) => visible.includes(id))
      .map((id): Row => {
        const entry = entries.findLast(({ state }) => state?.projectId === id && state.state !== "refused");
        if (entry) added.add(entry);
        const state = entry ? stateOf(entry, current) : current.ready.includes(id) ? "ready" : "down";
        return {
          ...(entry && shown(entry) && rowOf(caller, entry, current)),
          name: current.names[id] ?? `project-${id}`,
          projectId: id,
          state,
        };
      });
    const requests = entries.filter((entry) => !added.has(entry) && shown(entry));
    return {
      acceptsProjects: because === undefined,
      ...(because && { closedBecause: because }),
      projects: [...projects, ...requests.map((entry) => rowOf(caller, entry, current))],
    };
  };

  return [
    ["RequestProject", request],
    ["ListInstanceProjects", list],
  ];
}
