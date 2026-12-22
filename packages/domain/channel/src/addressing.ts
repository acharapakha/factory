import type {
  AssignmentId,
  Id,
  MessageKind,
  ProjectId,
  Ref,
  RunId,
  TypedMessageBody,
} from "@acharapakha/factory-contracts";
import { validateId, validateRef, validateRunId, validateTypedMessageBody } from "@acharapakha/factory-contracts";
import type { Result } from "@acharapakha/factory-contracts/kernel";
import { err, ok } from "@acharapakha/factory-contracts/kernel";

export type Address =
  | { readonly variant: "role"; readonly role: Id }
  | { readonly variant: "run"; readonly runId: RunId }
  | { readonly variant: "pipeline" }
  | { readonly variant: "human" };

interface Scope {
  readonly projectId: ProjectId;
  readonly pipelineId: Id;
}

interface RosterEntry extends Scope {
  readonly assignmentId: AssignmentId;
  readonly runId: RunId;
  readonly role: Id;
  readonly eligible: boolean;
}

export interface AddressInput extends Scope {
  readonly senderAssignmentId: AssignmentId;
  readonly address: Address;
  readonly kind: MessageKind;
  readonly roster: readonly RosterEntry[];
  readonly admittedAssignments?: readonly AssignmentId[];
  readonly humanAuthorized?: boolean;
  readonly reply?: Scope & {
    readonly visible: boolean;
    readonly messageId: Id;
    readonly correlationId: Id;
    readonly kind: MessageKind;
    readonly senderAssignmentId?: AssignmentId;
    readonly eligibleRespondents: readonly AssignmentId[];
    readonly options?: readonly string[];
  };
  readonly replyText?: string;
  readonly missingRoleSpawnAuthorized?: boolean;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validAddress(address: unknown): address is Address {
  if (!record(address)) return false;
  const keys = Object.keys(address).length;
  switch (address.variant) {
    case "role":
      return keys === 2 && validateId(address.role);
    case "run":
      return keys === 2 && validateRunId(address.runId);
    case "pipeline":
    case "human":
      return keys === 1;
    default:
      return false;
  }
}

/** An empty success means an authorized human route, a missing-role spawn, or an admitted audience lost before publication. */
export function resolveAddress(
  input: AddressInput,
): Result<readonly AssignmentId[], "invalid_request" | "access_denied" | "unroutable"> {
  const { address, kind, reply } = input;
  if (!validAddress(address) || (kind === "question" && address.variant === "pipeline")) return err("invalid_request");
  if ((kind === "answer" || kind === "ack") && !reply) return err("access_denied");
  if (reply) {
    if (
      reply.visible !== true ||
      reply.projectId !== input.projectId ||
      reply.pipelineId !== input.pipelineId ||
      !reply.eligibleRespondents.includes(input.senderAssignmentId) ||
      !validateId(reply.messageId) ||
      !validateId(reply.correlationId)
    )
      return err("access_denied");
    if (
      kind === "answer"
        ? reply.kind !== "question" ||
          (reply.options?.length && !reply.options.some((option) => option === input.replyText))
        : kind === "status"
          ? reply.kind !== "status_request"
          : kind !== "ack" || reply.kind === "status_request"
    )
      return err("invalid_request");
  }
  if (address.variant === "human") {
    return input.humanAuthorized === true &&
      (kind === "question" || (kind === "answer" && reply?.senderAssignmentId === undefined))
      ? ok([])
      : err("access_denied");
  }
  if (reply && reply.senderAssignmentId === undefined) return err("access_denied");
  const assignmentIds = new Set<AssignmentId>();
  for (const entry of input.roster) {
    if (
      entry.projectId !== input.projectId ||
      entry.pipelineId !== input.pipelineId ||
      entry.eligible !== true ||
      entry.assignmentId === input.senderAssignmentId ||
      (input.admittedAssignments && !input.admittedAssignments.includes(entry.assignmentId))
    )
      continue;
    const matchesAddress =
      address.variant === "pipeline" ||
      (address.variant === "role" ? entry.role === address.role : entry.runId === address.runId);
    if (reply ? entry.assignmentId === reply.senderAssignmentId : matchesAddress) assignmentIds.add(entry.assignmentId);
  }
  if (
    assignmentIds.size === 0 &&
    input.admittedAssignments === undefined &&
    !(
      kind === "question" &&
      address.variant === "role" &&
      input.missingRoleSpawnAuthorized === true &&
      !input.roster.some(
        (entry) =>
          entry.projectId === input.projectId && entry.pipelineId === input.pipelineId && entry.role === address.role,
      )
    )
  ) {
    return err("unroutable");
  }
  if ((kind === "question" || address.variant === "run" || reply !== undefined) && assignmentIds.size > 1)
    return err("unroutable");
  return ok([...assignmentIds]);
}

const sendKinds: ReadonlySet<unknown> = new Set([
  "answer",
  "status_request",
  "status",
  "decision",
  "handoff",
  "blocker",
  "finding",
  "ack",
]);

export interface ValidatedMessage {
  readonly body: TypedMessageBody;
  readonly refs: readonly Ref[];
}

function boundedText(value: string, limit: number): boolean {
  return value.trim().length > 0 && Array.from(value).length <= limit;
}

/** Validate an agent proposal with server-resolved refs. Dedicated publication paths own reserved kinds. */
export function validateMessage(input: unknown): Result<ValidatedMessage, "invalid_request" | "access_denied"> {
  if (
    !record(input) ||
    Object.keys(input).some((key) => !["operation", "kind", "body", "refs", "projectId"].includes(key)) ||
    !validateTypedMessageBody(input.body) ||
    input.kind !== input.body.variant
  )
    return err("invalid_request");
  const body = input.body;
  if (
    input.operation === "ask" ? body.variant !== "question" : input.operation !== "send" || !sendKinds.has(body.variant)
  ) {
    return err("invalid_request");
  }
  if (!("text" in body) || !boundedText(body.text, 65_536)) return err("invalid_request");
  if (
    body.variant === "question" &&
    (body.proposedDefault !== undefined ||
      new Set(body.options).size !== body.options.length ||
      !body.options.every((option) => boundedText(option, 4096)))
  ) {
    return err("invalid_request");
  }
  const supplied = input.refs === undefined ? [] : input.refs;
  if (!Array.isArray(supplied) || supplied.length > 32) return err("invalid_request");
  const refs: Ref[] = [];
  const keys = new Set<string>();
  for (const ref of supplied) {
    if (!validateRef(ref)) return err("invalid_request");
    if (ref.projectId !== input.projectId) return err("access_denied");
    const key = JSON.stringify([ref.kind, ref.id, ref.revision]);
    if (keys.has(key)) return err("invalid_request");
    keys.add(key);
    refs.push(ref);
  }
  return ok({ body, refs });
}
