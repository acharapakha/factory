// The owner's side of an approval: the inbox, the card, the challenge and the one decision.
import { randomUUID } from "node:crypto";
import {
  type ActorRef,
  type ApprovalChallenge,
  type ApprovalMark,
  type ApprovalQuestion,
  type ApprovalReturns,
  type ApprovalView,
  type Causation,
  type ClientPrincipal,
  type CommandId,
  type CommandReceipt,
  type DeskAction,
  type DeskEntry,
  type DeskEvidence,
  type DeskPage,
  type InboxInput,
  type IssueApprovalChallenge,
  type ItemId,
  type Labels,
  type ProjectId,
  type Ref,
  type SendBackApproval,
  type SubmitApprovalDecision,
  validateItemId,
  type WithdrawApproval,
} from "@acharapakha/factory-contracts";
import { commandKey, digest, digestBytes, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";
import { cite } from "@acharapakha/factory-domain/ledger";
import {
  isOwner,
  isProjectActive,
  listApprovals,
  type ProjectContext,
  readApproval,
  readApprovalChallenge,
  readTogether,
  recordApproval,
  replayCommand,
  StorageError,
  StorageRefusal,
} from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import type { StepUp } from "@acharapakha/factory-ports/step-up";
import { approvalFact, approvalPolicy, requestFactId } from "../approval-record.ts";
import { type Card, card, type StoredApproval } from "./card.ts";
import { changeOf } from "./change.ts";
import { markOf } from "./mark.ts";
import { mayReturn, returnsOf } from "./returns.ts";
import {
  programDecision,
  programMay,
  programMayWithdraw,
  programOffer,
  type Role,
  readsFor,
  roleOf,
} from "./who-approves.ts";

export type ApprovalProblem =
  | "invalid_request"
  | "access_denied"
  | "approval_code_required"
  | "IDEMPOTENCY_CONFLICT"
  | "stale_revision"
  | "cursor_expired"
  | "POLICY_STORE_UNAVAILABLE";
type Answer<T> = Promise<Result<T, ApprovalProblem>>;

const approvalStore = { isOwner, readApproval, readTogether };

export interface ApprovalApiDeps {
  readonly store?: typeof approvalStore;
  /** Opens a project, or `_instance`, exactly as far as this caller may. */
  resolve(principal: ActorRef | ClientPrincipal, ref: string): Promise<Result<ProjectContext, "not_found">>;
  /** The one person who may approve everything. Nobody else can, whatever they may open. */
  readonly owner: ActorRef;
  /** Whether a program with a login of its own may approve gates in this project. */
  passthrough(projectId: ProjectId): boolean;
  /** The paths that the project calls critical now. A program's answer must cover them, like the worker's check later. */
  criticalPaths(projectId: ProjectId): readonly string[];
  /** False when the owner confirms the merge of a change with a plain yes. Everything else still needs a code. */
  approvalCode(projectId: ProjectId): boolean;
  /** The check of that person's answers, on their own scope. Null while a code is needed and none is set up. */
  stepUp(owner: ProjectContext, method: ApprovalQuestion["method"]): Promise<StepUp | null>;
  /** Holds the exact change of each approval, by its digest. Without it no change can be read. */
  readonly files?: Pick<ArtifactStore, "get"> | undefined;
  readonly servingBuild: string;
}

export interface Caller {
  readonly principal: ClientPrincipal;
  readonly projectId: ProjectId;
}
interface Command<T> {
  check?(): Promise<void>;
  readonly commandId: CommandId;
  readonly schemaId: string;
  readonly expectedRevision?: string;
  readonly payload: T;
}
interface Proof {
  readonly challengeId: string;
  readonly proof: string;
}

const DECIDE = "SubmitApprovalDecision";
const CHALLENGE = "IssueApprovalChallenge";
const WITHDRAW = "WithdrawApproval";
const SEND_BACK = "SendBackApproval";
const PLAIN: Labels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };

/** What storage says when it refuses. Anything else is a fault and is thrown on. */
const PROBLEMS = new Map<string, ApprovalProblem>([
  ["IDEMPOTENCY_CONFLICT", "IDEMPOTENCY_CONFLICT"],
  ["late_answer", "stale_revision"],
  ["digest_mismatch", "stale_revision"],
  ["invalid_transition", "stale_revision"],
  ["challenge_closed", "access_denied"],
  ["challenge_expired", "access_denied"],
  ["ineligible_approver", "access_denied"],
  ["step_up_required", "access_denied"],
  ["operation_already_started", "stale_revision"],
  ["stale_revision", "stale_revision"],
  ["not_found", "access_denied"],
  ["invalid_request", "invalid_request"],
  ["conflict", "POLICY_STORE_UNAVAILABLE"],
  ["unavailable", "POLICY_STORE_UNAVAILABLE"],
  ["uncertain", "POLICY_STORE_UNAVAILABLE"],
]);
async function answered<T>(work: () => Answer<T>): Answer<T> {
  try {
    return await work();
  } catch (error) {
    const problem = error instanceof StorageError ? PROBLEMS.get(error.code) : undefined;
    if (!problem) throw error;
    return err(problem);
  }
}

/** The write can have run more than once, so only the receipt in storage is of the one that counts. */
async function storedReceipt(
  ctx: ProjectContext,
  request: Parameters<typeof replayCommand>[1],
): Answer<CommandReceipt> {
  const receipt = await replayCommand(ctx, request);
  return receipt ? ok(receipt) : err("POLICY_STORE_UNAVAILABLE");
}

const iso = (ms: number) => new Date(ms).toISOString();
/** Changes with every change of the stored approval. */
const revisionOf = ({ state, changedAt }: StoredApproval) => digest([state.scope.approvalId, state.tag, changedAt]);

/** A page ends at its last entry. The time and ID of that entry are no secret, so the cursor is only encoded. */
const encodeCursor = ({ changedAt, state }: StoredApproval) =>
  Buffer.from(JSON.stringify([changedAt, state.scope.approvalId])).toString("base64url");
function decodeCursor(cursor: string) {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [changedAt, approvalId]: unknown[] = value;
    return Number.isSafeInteger(changedAt) && typeof changedAt === "number" && typeof approvalId === "string"
      ? { changedAt, approvalId }
      : null;
  } catch {
    return null;
  }
}

function itemOf({ waiter }: StoredApproval): ItemId {
  if (!validateItemId(waiter.itemId)) throw new Error("Invalid stored item");
  return waiter.itemId;
}

/** As whom the caller may answer or take back the approval as it stands, if at all. */
type May = Role | null;

function actionsOf({ state, startedSteps }: StoredApproval, shown: boolean, may: May): DeskAction["operationId"][] {
  if (!may) return [];
  // Without the full card there is nothing to agree to.
  if (state.tag === "pending" && shown) return may === "owner" ? [CHALLENGE, DECIDE] : [DECIDE];
  return state.tag === "approved" && startedSteps.length === 0 ? [WITHDRAW] : [];
}

const UNSHOWN_TITLES = {
  pending: "This change cannot be shown",
  approved: "Approval granted",
  denied: "Approval denied",
  expired: "Approval expired",
  voided: "Approval voided",
  consumed: "Approval used",
} satisfies Record<ApprovalView["state"], string>;

function viewOf(projectId: ProjectId, stored: StoredApproval, shown: Card, may: May): ApprovalView {
  const { state, bundle, previousApprovalId, successorApprovalId, approver } = stored;
  const startedSteps = [...stored.startedSteps];
  const { scope } = state;
  if (!bundle) throw new Error("The approval has no evidence to show");
  const action = (operationId: DeskAction["operationId"]): DeskAction => ({
    operationId,
    targetId: scope.approvalId,
    expectedDigest: scope.scopeDigest,
    stepUpRequired: operationId !== WITHDRAW,
  });
  // The card needs a running or paused item, even after the decision has been recorded.
  const fallback =
    state.tag === "voided" && state.cause === "revoked" ? "Approval withdrawn" : UNSHOWN_TITLES[state.tag];
  const title = shown.shown ? shown.title : fallback;
  const alone = approver?.via !== undefined && state.tag !== "pending";
  // A program can choose any name for its login, also one that sounds like the review.
  const by =
    approver?.kind === "service" && approver.via === "publication-rule"
      ? "the publication rule"
      : approver?.kind === "service" && approver.via === "agent-review"
        ? "an independent review"
        : approver?.via;
  const actionTaken = state.tag === "denied" ? "Sent back" : "Approved";
  const assessment = bundle.items.find(({ ref }) => ref.kind === "gate_assessment")?.ref.provenanceRef;
  return {
    projectId,
    entryId: scope.approvalId,
    revision: revisionOf(stored),
    scope,
    state: state.tag,
    bundle,
    title: alone ? `[${actionTaken} without you by ${by}] ${title}` : title,
    consequences: {
      approve: shown.text,
      deny: "Nothing is pushed or merged for this request.",
    },
    ...(assessment === undefined ? {} : { assessmentRef: assessment }),
    stepUpRequired: true,
    actions: actionsOf(stored, shown.shown, may).map(action),
    ...(state.tag === "approved"
      ? {
          withdrawal: startedSteps.length
            ? { eligible: false, reason: "already_started", startedSteps }
            : { eligible: true, startedSteps },
        }
      : {}),
    ...(state.tag === "voided" ? { voidCause: state.cause } : {}),
    ...(previousApprovalId === null ? {} : { previousApprovalId }),
    ...(successorApprovalId === null ? {} : { successorApprovalId }),
    labels: bundle.labels,
    provenanceRef: requestFactId(scope.approvalId),
    disclosureScopeRef: projectId,
  };
}

function entryOf(stored: StoredApproval, view: ApprovalView): DeskEntry {
  const itemId = itemOf(stored);
  const { projectId, entryId, revision, labels, provenanceRef, disclosureScopeRef, actions, scope } = view;
  return {
    projectId,
    entryId,
    revision,
    createdAt: iso(stored.openedAt),
    updatedAt: iso(stored.changedAt),
    actor: scope.actorRef,
    thread: { itemId },
    correlationId: view.assessmentRef ?? entryId,
    body: {
      schemaId: "urn:factory:human-desk:DeskBody:1",
      value: { variant: "inline", data: { variant: "approval", view } },
      labels,
      provenanceRef,
      disclosureScopeRef,
    },
    links: [{ operationId: "GetApproval", targetId: entryId, itemId }],
    actions,
    delivery: [],
  };
}

export function approvalApi(deps: ApprovalApiDeps) {
  const store = deps.store ?? approvalStore;
  const cardOf = async (ctx: ProjectContext, stored: StoredApproval) => {
    // The same conditions as for the approval itself.
    const programs =
      deps.passthrough(ctx.projectId) && !deps.approvalCode(ctx.projectId) && (await isProjectActive(ctx));
    return store.readTogether(ctx, (read) => card(read, stored, programs, deps.criticalPaths(ctx.projectId)));
  };
  const roleOfCaller = ({ principal, projectId }: Caller) => roleOf(principal, deps.owner, deps.passthrough(projectId));

  /** The owner's own scope, or null for everyone else. */
  async function ownerScope(caller: Caller) {
    const { principal } = caller;
    if (roleOfCaller(caller) !== "owner") return null;
    const scope = await deps.resolve(principal, "_instance");
    return scope.ok ? scope.value : null;
  }

  async function mayOf(principal: ClientPrincipal, role: May, ctx: ProjectContext, stored: StoredApproval) {
    if (role !== "program") return role;
    const pending = stored.state.tag === "pending";
    if (pending && principal.actor.via === "publication-rule") return null;
    return (
      pending
        ? await store.readTogether(ctx, (read) => programOffer(read, stored, deps.criticalPaths(ctx.projectId)))
        : programMayWithdraw(principal, stored.approver)
    )
      ? role
      : null;
  }

  async function methodOf(ctx: ProjectContext, { state }: StoredApproval): Promise<ApprovalQuestion["method"]> {
    if (state.scope.kind !== "gate" || deps.approvalCode(ctx.projectId)) return "totp";
    return (await isProjectActive(ctx)) ? "yes" : "totp";
  }

  /** The session's own challenge and how it is answered. */
  async function question(caller: Caller, approvalId: string): Promise<ApprovalQuestion | null> {
    const found = await openAsOwner(caller, approvalId);
    const issued = found && (await readApprovalChallenge(found.ctx, approvalId, caller.principal));
    if (!issued) return null;
    const { challengeId, expiresAt, state } = issued;
    const closed = state === "issued" && found.stored.state.tag !== "pending";
    return {
      projectId: caller.projectId,
      approvalId,
      challengeId,
      method: await methodOf(found.ctx, found.stored),
      expiresAt: iso(expiresAt),
      state: closed ? "cancelled" : state,
    };
  }

  /** The approval for the owner or for a program that may read it. Unknown and forbidden look the same. */
  async function open(caller: Caller, approvalId: string) {
    const { principal, projectId } = caller;
    const owner = await ownerScope(caller);
    if (!owner && roleOfCaller(caller) !== "program") return null;
    const project = await deps.resolve(principal, projectId);
    // Owning the installation is not enough. A plain member of a project decides nothing in it.
    if (!project.ok || (owner && !store.isOwner(project.value))) return null;
    return withCard(project.value, owner, approvalId);
  }

  async function withCard(ctx: ProjectContext, owner: ProjectContext | null, approvalId: string) {
    const stored = await store.readApproval(ctx, approvalId);
    // Without evidence there is no card. An approval inside a run has no receiver for its answer yet.
    return stored?.waiter.kind === "item" && stored.bundle ? { ctx, owner, stored } : null;
  }

  /** Programs can ask about returns only on a gate they could decide. */
  const mayAskReturns = async ({ ctx, owner, stored }: NonNullable<Awaited<ReturnType<typeof open>>>) =>
    owner !== null ||
    (!deps.approvalCode(ctx.projectId) &&
      (await store.readTogether(ctx, (read) => programMay(deps.criticalPaths(ctx.projectId))(read, stored))));

  /** `open` for a read. A chat of the owner gets no further than this, and only while the owner owns the installation. */
  async function openToRead(caller: Caller, approvalId: string) {
    const { principal, projectId } = caller;
    if (!readsFor(principal, deps.owner)) return open(caller, approvalId);
    if (!(await deps.resolve(deps.owner, "_instance")).ok) return null;
    const project = await deps.resolve(principal, projectId);
    return project.ok ? withCard(project.value, null, approvalId) : null;
  }

  async function openAsOwner(caller: Caller, approvalId: string) {
    const found = await open(caller, approvalId);
    return found?.owner ? { ...found, owner: found.owner } : null;
  }

  /**
   * Whether this caller gave exactly this answer before. Its right to it can have ended since, and a repeat still gets the
   * first receipt. Asked before the command is scanned, so that a caller without the right learns nothing from the scan.
   */
  const answeredBefore = async (...command: Parameters<typeof replayCommand>) => {
    try {
      return (await replayCommand(...command)) !== undefined;
    } catch (error) {
      // The ID belongs to another answer of the caller, which gives no right to this one.
      if (error instanceof StorageRefusal && error.code === "IDEMPOTENCY_CONFLICT") return false;
      throw error;
    }
  };

  function commandOf(
    { principal, projectId }: Caller,
    operationName: string,
    approvalId: string,
    {
      commandId,
      schemaId,
      expectedRevision,
      payload,
    }: Command<IssueApprovalChallenge | SubmitApprovalDecision | WithdrawApproval | SendBackApproval>,
  ) {
    const causation: Causation = { variant: "request", requestId: commandId, correlationId: commandId };
    const { principalScopeId, actor } = principal;
    const resultingRef: Ref = {
      projectId,
      kind: "approval",
      id: approvalId,
      schemaId: "urn:factory:human-desk:ApprovalView:1",
      labels: PLAIN,
      provenanceRef: requestFactId(approvalId),
    };
    // A plain copy, so a field that is absent is absent in the digest too.
    const plain: JsonValue = JSON.parse(JSON.stringify(payload));
    const request = {
      commandId,
      operationName,
      target: approvalId,
      preconditions: { expectedRevision: expectedRevision ?? null },
      payload: plain,
      originalSchemaId: schemaId,
      causation,
      servingBuild: deps.servingBuild,
    };
    const { instanceId } = actor;
    const key = commandKey({ variant: "project", projectId, principalScopeId, instanceId, commandId });
    const identity = {
      workflowId: `command/${key}`,
      effectSeq: 0,
      operation: operationName,
      input: { target: approvalId, preconditions: request.preconditions, payload: request.payload },
    };
    return { request, identity, resultingRef };
  }

  /** Why the card the caller answers is not the one that stands now, if it isn't. */
  function stale(stored: StoredApproval, command: Command<{ readonly expectedDigest: string }>) {
    const { expectedRevision, payload } = command;
    return (
      stored.state.tag !== "pending" ||
      stored.state.scope.scopeDigest !== payload.expectedDigest ||
      (expectedRevision !== undefined && expectedRevision !== revisionOf(stored))
    );
  }

  /**
   * The caller's reason word for word, checked. It goes into the write that names it, so words of an answer that did not
   * count are never stored. Null when it can't be kept.
   */
  function reason(ctx: ProjectContext, principal: ClientPrincipal, itemId: ItemId, text: string) {
    const { actor, channel } = principal;
    const citationId = randomUUID();
    const receivedAt = iso(Date.now());
    const kind = principal.verifiedOwnerChannel ? "owner_verbatim" : "quoted_third_party";
    const labels = principal.verifiedOwnerChannel ? PLAIN : { ...PLAIN, untrusted: true, uSources: [citationId] };
    const citation = cite({
      citationId,
      projectId: ctx.projectId,
      kind,
      channel: channel ?? "api",
      authenticatedOwnerChannel: principal.verifiedOwnerChannel,
      text,
      textDigest: digestBytes(Buffer.from(text)),
      itemId,
      receivedAt,
      actor,
      labels,
      provenanceRef: citationId,
    });
    if (!citation.ok) return null;
    return {
      citation: citation.value,
      provenance: {
        provenanceId: citationId,
        sourceKind: kind,
        producer: actor,
        parentRefs: [],
        observedAt: receivedAt,
        labels,
      },
    };
  }

  return {
    get: (caller: Caller, approvalId: string): Answer<ApprovalView> =>
      answered(async () => {
        const found = await openToRead(caller, approvalId);
        if (!found) return err("access_denied");
        const { ctx, stored } = found;
        const may = await mayOf(caller.principal, roleOfCaller(caller), ctx, stored);
        return ok(viewOf(caller.projectId, stored, await cardOf(ctx, stored), may));
      }),

    readChange: (caller: Caller, approvalId: string, memberId: string): Answer<DeskEvidence> =>
      answered(async () => {
        const found = await openToRead(caller, approvalId);
        if (!found) return err("access_denied");
        if (!deps.files) return err("POLICY_STORE_UNAVAILABLE");
        return changeOf(deps.files, caller.projectId, found.stored, memberId);
      }),

    inbox: (caller: Caller, input: InboxInput): Answer<DeskPage> =>
      answered(async () => {
        const { principal, projectId } = caller;
        const project = await deps.resolve(principal, projectId);
        if (!project.ok) return err("access_denied");
        const ctx = project.value;
        const { state = "open", limit = 25, cursor, snapshotId } = input;
        const after = cursor === undefined ? undefined : decodeCursor(cursor);
        // Pages are read live. No snapshot is kept that a later page could come from.
        if (after === null || snapshotId !== undefined) return err("cursor_expired");
        const role = roleOfCaller(caller);
        // The owner answers only with the owner's right on the project and on the installation.
        const asked = role === "owner" && !(store.isOwner(ctx) && (await ownerScope(caller))) ? null : role;
        const takenAt = Date.now();
        const found = await listApprovals(ctx, {
          open: state === "open",
          limit: limit + 1,
          ...(after ? { after } : {}),
        });
        const page = found.slice(0, limit);
        const entries: DeskEntry[] = [];
        for (const stored of page) {
          const may = await mayOf(principal, asked, ctx, stored);
          entries.push(entryOf(stored, viewOf(projectId, stored, await cardOf(ctx, stored), may)));
        }
        const last = page.at(-1);
        return ok({
          snapshot: {
            projectId,
            eventMajor: 1,
            // No event stream resumes from the inbox yet, so this only names the read.
            cursor: `inbox-${takenAt}`,
            takenAt: iso(takenAt),
            projection: {
              projectId,
              kind: "projection",
              id: "inbox",
              schemaId: "urn:factory:human-desk:DeskPage:1",
              labels: PLAIN,
              provenanceRef: "inbox",
            },
          },
          entries,
          ...(found.length > limit && last ? { next: encodeCursor(last) } : {}),
        });
      }),

    issueChallenge: (
      caller: Caller,
      approvalId: string,
      command: Command<IssueApprovalChallenge>,
    ): Answer<CommandReceipt> =>
      answered(async () => {
        const found = await openAsOwner(caller, approvalId);
        if (!found) return err("access_denied");
        const { ctx, owner, stored } = found;
        await command.check?.();
        const { request, identity, resultingRef } = commandOf(caller, CHALLENGE, approvalId, command);
        const earlier = await replayCommand(ctx, request);
        if (earlier) return ok(earlier);
        if (stale(stored, command) || !(await cardOf(ctx, stored)).shown) return err("stale_revision");
        const stepUp = await deps.stepUp(owner, await methodOf(ctx, stored));
        if (!stepUp) return err("approval_code_required");
        const { expectedDigest } = command.payload;
        const challenge = await stepUp.challenge(approvalId, expectedDigest, caller.principal.sessionId);
        if (!challenge.ok)
          return err(challenge.error.kind === "unavailable" ? "POLICY_STORE_UNAVAILABLE" : "access_denied");
        await recordApproval(
          ctx,
          identity,
          approvalPolicy,
          async ({ area }) => {
            await area.issue(challenge.value, { variant: "approval", approvalId, expectedDigest });
            await area.apply(request, resultingRef);
            return { result: approvalId };
          },
          caller.principal,
        );
        return storedReceipt(ctx, request);
      }),

    readChallenge: (caller: Caller, approvalId: string): Answer<ApprovalChallenge> =>
      answered(async () => {
        const asked = await question(caller, approvalId);
        // This answer can only name a code.
        return asked?.method === "totp" ? ok({ ...asked, method: "totp" }) : err("access_denied");
      }),

    readQuestion: (caller: Caller, approvalId: string): Answer<ApprovalQuestion> =>
      answered(async () => {
        const asked = await question(caller, approvalId);
        return asked ? ok(asked) : err("access_denied");
      }),

    readMark: (caller: Caller, approvalId: string): Answer<ApprovalMark> =>
      answered(async () => {
        const found = await openToRead(caller, approvalId);
        if (!found) return err("access_denied");
        const { ctx, stored } = found;
        const mark = await store.readTogether(ctx, (read) => markOf(read, stored));
        return ok({ projectId: caller.projectId, approvalId, scopeDigest: stored.state.scope.scopeDigest, ...mark });
      }),

    decide: (
      caller: Caller,
      approvalId: string,
      command: Command<SubmitApprovalDecision>,
      code?: Proof,
    ): Answer<CommandReceipt> =>
      answered(async () => {
        const found = await open(caller, approvalId);
        if (!found) return err("access_denied");
        const { ctx, owner, stored } = found;
        const { principal } = caller;
        const { commandId, payload } = command;
        const { expectedDigest, decision, note } = payload;
        // On this command a program can only approve, without a note or an answer to the owner's question.
        if (
          !owner &&
          (decision !== "approve" || note !== undefined || code || principal.actor.via === "publication-rule")
        )
          return err("access_denied");
        if (owner && payload.checked !== undefined) return err("invalid_request");
        const checked = payload.checked?.slice();
        const mayApprove = programDecision(checked, deps.criticalPaths(ctx.projectId));
        const { request, identity, resultingRef } = commandOf(caller, DECIDE, approvalId, command);
        const may = owner || (await store.readTogether(ctx, async (read) => Boolean(await mayApprove(read, stored))));
        if (!may && !(await answeredBefore(ctx, request))) return err("access_denied");
        await command.check?.();
        // A repeated command gets its first answer and spends no second code.
        const itemId = itemOf(stored);
        // First of all, so words that can't be kept don't cost a code.
        const said = note?.trim() ? reason(ctx, principal, itemId, note) : undefined;
        if (said === null) return err("invalid_request");
        const earlier = await replayCommand(ctx, request);
        if (earlier) return ok(earlier);
        if (stale(stored, command)) return err("stale_revision");

        // The same command may have won since the look above. Then this copy gets that receipt.
        const unless = async (problem: ApprovalProblem) => {
          const winner = await replayCommand(ctx, request);
          return winner ? ok(winner) : err(problem);
        };

        let evidence: Awaited<ReturnType<StepUp["verify"]>> | undefined;
        if (!owner) {
          if (!(await cardOf(ctx, stored)).shown) return err("stale_revision");
        } else if (decision === "approve") {
          if (!code) return err("invalid_request");
          if (!(await cardOf(ctx, stored)).shown) return err("stale_revision");
          // Checked before the code, so a code typed for another session's challenge isn't spent.
          const issued = await readApprovalChallenge(ctx, approvalId, principal);
          if (issued?.state !== "issued" || issued.challengeId !== code.challengeId) return unless("access_denied");
          const method = await methodOf(ctx, stored);
          if (method === "totp" && code.proof === "yes") return err("approval_code_required");
          const stepUp = await deps.stepUp(owner, method);
          if (!stepUp) return err("approval_code_required");
          evidence = await stepUp.verify(issued.challengeId, code.proof, expectedDigest);
          if (!evidence.ok) {
            const { kind } = evidence.error;
            if (kind === "invalid_code" || kind === "invalid_input") return err("invalid_request");
            if (kind === "unavailable") return err("POLICY_STORE_UNAVAILABLE");
            // Another copy has just spent it and its decision isn't stored yet, so a repeat will find the answer.
            return unless(kind === "challenge_closed" ? "POLICY_STORE_UNAVAILABLE" : "access_denied");
          }
        } else if (code) return err("invalid_request");

        const citationRef = said?.citation.citationId;
        const proof = evidence?.ok ? evidence.value : undefined;
        await recordApproval(
          ctx,
          identity,
          approvalPolicy,
          async ({ area, labelCursor }) => {
            const response = {
              commandId,
              approvalId,
              expectedDigest,
              decision,
              ...(citationRef === undefined ? {} : { citationRef }),
              ...(proof ? { stepUpEvidenceRef: proof.challengeId } : {}),
            };
            const state = owner
              ? await area.decide(response, true, proof)
              : await area.approveWithoutOwner(response, mayApprove);
            // The project may have stopped serving while this answer waited for the approval lock.
            if ((!owner || proof?.method === "yes") && deps.approvalCode(ctx.projectId))
              throw new StorageRefusal("step_up_required");
            await area.apply(request, resultingRef);
            const fact = approvalFact({
              approvalId,
              itemId,
              scopeDigest: expectedDigest,
              state: state === "approved" ? "approved" : "denied",
              method: proof?.method,
              checked,
              labels: PLAIN,
              actor: principal.actor,
              servingBuild: deps.servingBuild,
              at: iso(Date.now()),
              causation: request.causation,
              labelCursor: await labelCursor(),
            });
            return { result: approvalId, entries: [fact], ...(said && { quotes: [said] }) };
          },
          principal,
        );
        return storedReceipt(ctx, request);
      }),

    readReturns: (caller: Caller, approvalId: string): Answer<ApprovalReturns> =>
      answered(async () => {
        const found = await open(caller, approvalId);
        if (!found || !(await mayAskReturns(found))) return err("access_denied");
        const { ctx, stored } = found;
        const returns = await store.readTogether(ctx, (read) => returnsOf(read, stored));
        return ok({ projectId: caller.projectId, approvalId, scopeDigest: stored.state.scope.scopeDigest, ...returns });
      }),

    /** A program's note is quoted evidence, never an instruction from the owner. */
    sendBack: (caller: Caller, approvalId: string, command: Command<SendBackApproval>): Answer<CommandReceipt> =>
      answered(async () => {
        const found = await open(caller, approvalId);
        if (!found) return err("access_denied");
        const { ctx, stored } = found;
        const { principal } = caller;
        const { commandId, payload } = command;
        const { expectedDigest, note, showNext } = payload;
        if (!found.owner && showNext) return err("invalid_request");
        const { request, identity, resultingRef } = commandOf(caller, SEND_BACK, approvalId, command);
        if (!(await mayAskReturns(found)) && !(await answeredBefore(ctx, request))) return err("access_denied");
        await command.check?.();
        const itemId = itemOf(stored);
        const said = reason(ctx, principal, itemId, note);
        if (!said) return err("invalid_request");
        const earlier = await replayCommand(ctx, request);
        if (earlier) return ok(earlier);
        if (stale(stored, command)) return err("stale_revision");
        if (!found.owner && !(await cardOf(ctx, stored)).shown) return err("stale_revision");
        const citationRef = said.citation.citationId;
        await recordApproval(
          ctx,
          identity,
          approvalPolicy,
          async ({ area, labelCursor }) => {
            await area.sendBack(
              { commandId, approvalId, expectedDigest, decision: "deny", citationRef },
              mayReturn,
              programMay(deps.criticalPaths(ctx.projectId)),
              showNext,
            );
            if (!found.owner && deps.approvalCode(ctx.projectId)) throw new StorageRefusal("step_up_required");
            await area.apply(request, resultingRef);
            const fact = approvalFact({
              approvalId,
              itemId,
              scopeDigest: expectedDigest,
              state: "sent_back",
              labels: PLAIN,
              actor: principal.actor,
              servingBuild: deps.servingBuild,
              at: iso(Date.now()),
              causation: request.causation,
              labelCursor: await labelCursor(),
            });
            return { result: approvalId, entries: [fact], quotes: [said] };
          },
          principal,
        );
        return storedReceipt(ctx, request);
      }),

    /** As long as no step was sent, the owner takes back any approval, and a program its own. */
    withdraw: (caller: Caller, approvalId: string, command: Command<WithdrawApproval>): Answer<CommandReceipt> =>
      answered(async () => {
        const found = await open(caller, approvalId);
        if (!found) return err("access_denied");
        const { ctx, owner, stored } = found;
        const { principal } = caller;
        if (!owner && !programMayWithdraw(principal, stored.approver)) return err("access_denied");
        const { expectedRevision, payload } = command;
        await command.check?.();
        const { request, identity, resultingRef } = commandOf(caller, WITHDRAW, approvalId, command);
        const earlier = await replayCommand(ctx, request);
        if (earlier) return ok(earlier);
        if (expectedRevision !== undefined && expectedRevision !== revisionOf(stored)) return err("stale_revision");
        await recordApproval(
          ctx,
          identity,
          approvalPolicy,
          async ({ area, labelCursor }) => {
            await area.withdraw(approvalId, payload.expectedDigest);
            await area.apply(request, resultingRef);
            const fact = approvalFact({
              approvalId,
              itemId: itemOf(stored),
              scopeDigest: payload.expectedDigest,
              state: "withdrawn",
              labels: PLAIN,
              actor: principal.actor,
              servingBuild: deps.servingBuild,
              at: iso(Date.now()),
              causation: request.causation,
              labelCursor: await labelCursor(),
            });
            return { result: approvalId, entries: [fact] };
          },
          principal,
        );
        return storedReceipt(ctx, request);
      }),
  };
}
