import {
  type CommandReceipt,
  type InstanceProjects,
  type ProjectId,
  type ProjectLifecycleCommand,
  type RequestProjectInput,
  type RequestProjectResult,
  validateContract,
  validateInstanceProjectState,
  validateProjectName,
  validateProjectRequestProblemCode,
  validateRequestProjectResult,
} from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Binding, Problem, Receipts } from "./approvals.ts";

type Listed = InstanceProjects["projects"][number];
/** A test can send what no factory says yet, so state and problem are any text here. */
interface Row {
  name: string;
  state: string;
  projectId?: ProjectId;
  revision?: number;
  request?: RequestProjectResult;
  repository?: string;
  linearTeam?: string;
  since?: string;
  found?: unknown;
  problem?: unknown;
}
interface Command {
  readonly commandId: CommandReceipt["commandId"];
  readonly schemaId: string;
  readonly expectedRevision?: string;
  readonly payload: ProjectLifecycleCommand;
}

const idOf = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}` as ProjectId;
export const SHOP = idOf(1);
export const DOCS = idOf(2);
export const LIFECYCLE = "ControlProjectLifecycle";
/** In these states the launcher serves nothing of the project yet. */
const UNSERVED = ["checking", "setting_up", "refused"];
const isServed = (row: Row): row is Row & { projectId: ProjectId } =>
  row.projectId !== undefined && !UNSERVED.includes(row.state);
const isWritable = (row: Row) => isServed(row) && row.state !== "archived";
const SETTABLE = ["name", "state", "repository", "linearTeam", "found", "problem"];

/** The installation's projects. Nothing here moves by itself: a test says how far an addition has come. */
export function projectCommands(
  now: () => number,
  { receipts, lostReplies, receiptKey }: Receipts,
  OperationProblem: Problem,
  nameOf: (repository: string) => string | undefined,
  openTicket: (projectId: ProjectId) => string | undefined,
  resumeState: () => "starting" | "ready" | "down",
  controllable: boolean,
) {
  const time = () => new Date(now()).toISOString();
  const rows: Row[] = [
    { name: "shop", projectId: SHOP, revision: 1, state: "ready" },
    { name: "docs", projectId: DOCS, revision: 1, state: "ready" },
  ];
  let made = rows.length;
  let closed: string | undefined;
  const served = () =>
    rows.filter(isServed).map(({ projectId, name, state }) => ({ projectId, name, archived: state === "archived" }));
  const listed = ({ revision, request, ...row }: Row) => ({
    ...row,
    ...(request && { requestId: request.requestId }),
    ...(controllable && isWritable(row) && revision !== undefined && { revision: String(revision) }),
  });

  const list: Binding = [
    "ListInstanceProjects",
    () => ({
      acceptsProjects: closed === undefined,
      ...(closed !== undefined && { closedBecause: closed }),
      projects: rows.map(listed),
    }),
  ];

  const request: Binding = [
    "RequestProject",
    (_caller, input): RequestProjectResult => {
      const { requestId, repository, linearTeam, name = nameOf(repository) } = input as RequestProjectInput;
      if (!name) throw new OperationProblem("invalid_request");
      const row = rows.find((known) => known.request?.requestId === requestId);
      let request = row?.request;
      if (row) {
        if (row.repository !== repository || row.linearTeam !== linearTeam || row.name !== name)
          throw new OperationProblem("IDEMPOTENCY_CONFLICT");
      }
      if (!request) {
        if (closed !== undefined) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
        const since = time();
        request = { name, requestId, state: "checking", since };
        rows.push({ name, repository, linearTeam, state: "checking", since, request });
      }
      // The router closes the socket on a non-problem error. The request is already in the list.
      if (lostReplies.delete(requestId)) throw new Error("Scripted lost reply");
      return request;
    },
  ];

  /** What the operator decides, in its order. */
  function decide(row: Row, projectId: ProjectId, { expectedRevision, payload: { variant } }: Command) {
    const declined = (code: string, recoveryRef?: string) => ({
      disposition: "declined",
      decline: { code, recovery: recoveryRef ? { variant: "ref", recoveryRef } : { variant: "none" } },
    });
    if (expectedRevision !== String(row.revision)) return declined("stale_revision");
    if ((row.state === "paused") !== (variant === "resume")) return declined("invalid_request");
    const ticket = variant === "suspend" && openTicket(projectId);
    if (ticket) return declined("unroutable", `open_item:${ticket}`);
    row.state = variant === "suspend" ? "paused" : resumeState();
    row.revision = (row.revision ?? 0) + 1;
    delete row.since;
    delete row.problem;
    return {
      disposition: "applied",
      resultingRef: {
        projectId,
        kind: "project",
        id: projectId,
        revision: String(row.revision),
        schemaId: "urn:factory:common:ProjectId:1",
        labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
        provenanceRef: "stand-in",
      },
    };
  }

  const control: Binding = [
    LIFECYCLE,
    (caller, input, params) => {
      const command = input as Command;
      const { commandId, schemaId, expectedRevision, payload } = command;
      const row = rows.find(({ projectId }) => projectId === params.projectId);
      if (!row?.projectId || !isWritable(row)) return;
      if (!expectedRevision || (payload.variant !== "suspend" && payload.variant !== "resume"))
        throw new OperationProblem("invalid_request");
      const { projectId } = row;
      const normalizedInputDigest = digest({
        operationName: LIFECYCLE,
        target: projectId,
        preconditions: { expectedRevision },
        payload: { variant: payload.variant },
      });
      const key = receiptKey(caller, projectId, commandId);
      const saved = receipts.get(key);
      if (saved) {
        if (saved.normalizedInputDigest !== normalizedInputDigest) throw new OperationProblem("IDEMPOTENCY_CONFLICT");
        return saved;
      }
      if (closed !== undefined) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
      const receipt = {
        instanceId: caller.actor.instanceId,
        projectId,
        commandId,
        principalScopeId: caller.principalScopeId,
        operationName: LIFECYCLE,
        normalizedInputDigest,
        originalSchemaId: schemaId,
        actor: caller.actor,
        acceptedAt: time(),
        causation: { variant: "request", requestId: commandId, correlationId: commandId },
        servingBuild: "stand-in",
        ...decide(row, projectId, command),
      } as CommandReceipt;
      receipts.set(key, receipt);
      if (lostReplies.delete(commandId)) throw new Error("Scripted lost reply");
      return receipt;
    },
  ];

  /** Changes a unique row of that name, or adds one as if a chat or the terminal had asked for it. */
  function set(change: unknown): string {
    if (typeof change !== "object" || change === null || !Object.keys(change).every((key) => SETTABLE.includes(key)))
      return "invalid control";
    const { name, state, ...more } = change as Partial<Listed>;
    if (!validateProjectName(name) || typeof state !== "string" || !state) return "invalid control";
    const [prior, duplicate] = rows.filter((known) => known.name === name);
    if (duplicate) return `ambiguous project name: ${name}`;
    const since = time();
    const row: Row = { ...(prior ?? { repository: `example-org/${name}`, linearTeam: name }), name, state, since };
    delete row.problem;
    Object.assign(row, more);
    // A refused request gives its ID back. Any other has one as soon as its check is over.
    if (state === "refused") delete row.projectId;
    else if (state !== "checking" && !row.projectId) Object.assign(row, { projectId: idOf(made + 1), revision: 1 });
    const { code } = more.problem ?? {};
    // Unknown states and codes are deliberate fixtures for clients. Check known answers before storing them.
    if (
      validateInstanceProjectState(state) &&
      !(typeof code === "string" && !validateProjectRequestProblemCode(code)) &&
      !validateContract("urn:factory:projects:InstanceProjects:1", { acceptsProjects: true, projects: [listed(row)] })
        .ok
    )
      return "invalid control";
    if (row.request) {
      const progress = { ...row.request, state, since };
      if (validateRequestProjectResult(progress)) row.request = progress;
    }
    if (!prior?.projectId && row.projectId) made++;
    if (prior) rows[rows.indexOf(prior)] = row;
    else rows.push(row);
    return "changed";
  }

  return {
    bindings: [list, request, control],
    served,
    set,
    close(because: string | undefined) {
      closed = because;
    },
  };
}
