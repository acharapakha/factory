import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { digest, type JsonValue, verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import type { Instant, Result } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { type RefusalCode, StorageRefusal, TransactionError } from "../errors.ts";
import * as sql from "../statements/approvals.ts";
import * as effects from "../statements/effects.ts";
import { releaseFinished } from "../statements/items.ts";
import { projectActive } from "../statements/project-active.ts";
import { type FindingReturnRecord, type SentBack, save } from "../statements/ship.ts";
import { clock } from "../statements/step-up.ts";
import { principalKey, type Tx } from "../transaction.ts";
import { priorAnswer, recordActivityWith, rejectNul, repository } from "./activity.ts";
import { carriedApproval } from "./carried.ts";
import { appendEntries, labelCursor } from "./evidence.ts";
import { enqueueIntent } from "./outbox.ts";
import { type Reads, reads } from "./reads.ts";
import { type CommandRequest, disposeWithin } from "./receipts.ts";
import { itemText, withheldFromWriter } from "./run-evidence.ts";
import { joinedLabels, type LabelRules } from "./runs.ts";

type Binding = { challengeId: string; approvalId: string; aggregateDigest: string };
type Proof = Binding & ({ method: "recovery" | "yes" } | { method: "totp"; timeStep: number });
type Challenge = Binding & { issuedAt: Instant; expiresAt: Instant };
interface Subject {
  variant: "approval";
  approvalId: string;
  expectedDigest: C.Digest;
}
type Review = { rules: readonly string[]; checked: readonly string[] };
type AgentReview = { reviewRunId: string; rules: readonly string[]; sameProvider?: boolean };
type Event =
  | { type: "approve"; expectedDigest: C.Digest; approver: { eligible: boolean; stepUpVerified: boolean } }
  | { type: "approve_without_owner"; expectedDigest: C.Digest; nothingCritical: boolean; review?: Review }
  | { type: "deny" | "ttl_elapsed" | NonNullable<C.ApprovalView["voidCause"]> };
type Transition<S> = Result<{ state: S }, { rejected: RefusalCode }>;
interface Policy {
  approval(state: sql.ApprovalState, event: Event): Transition<sql.ApprovalState>;
  issueChallenge(input: Omit<Challenge, "expiresAt">): { tag: string; challenge: Challenge };
  stepUpTransition(
    state: { tag: "issued"; challenge: Challenge },
    event: { type: "proof_received"; proof: Proof; at: Instant; scopeKind: C.ApprovalScope["kind"] },
  ): Transition<{ tag: string }>;
}
interface Opening {
  scope: C.ApprovalScope;
  bindingDigest: C.Digest;
  waiter: sql.Waiter;
  previousApprovalId?: string;
  bundle?: C.ApprovalEvidenceBundle;
}
function refuse(code: RefusalCode, detail?: string): never {
  throw new StorageRefusal(code, detail);
}
function instant(n: number): n is Instant {
  return Number.isSafeInteger(n) && n >= 0;
}
function challengeOwner(ctx: ProjectContext, client?: C.ClientPrincipal) {
  const repo = repository(ctx);
  const key = principalKey(repo.actor);
  if (
    !key ||
    !client ||
    !C.validateClientPrincipal(client) ||
    !client.verifiedOwnerChannel ||
    repo.ownerChannel !== client.channel ||
    repo.principalScopeId !== client.principalScopeId ||
    !isDeepStrictEqual(repo.actor, client.actor)
  )
    refuse("invalid_request", "challenge owner");
  return [key, client.principalScopeId, client.sessionId] as const;
}
function bind(ctx: ProjectContext, policy: Policy, client?: C.ClientPrincipal) {
  const repo = repository(ctx);
  const owner = () => challengeOwner(ctx, client);
  return (tx: Tx, project: string) => {
    // Two approvals locked in either order could deadlock, so an activity locks one besides those it opened itself.
    const opened = new Set<string>();
    let held: string | undefined;
    let labelsHeld = false;
    async function lockApproval(id: string) {
      if (!opened.has(id)) {
        if (labelsHeld && held !== id) refuse("lock_order", "approval after labels");
        if (held !== undefined && held !== id) refuse("lock_order", "a second approval");
        held = id;
      }
      const [current] = await tx.query(sql.lock, id);
      if (!current) refuse("unknown_approval");
      return current.state;
    }
    // Item transitions (including cancel) hold the project labels before the item. Take them in that order
    // inside the area, after locking the approval. The caller still finishes its area work before publishing.
    function lockLabels() {
      labelsHeld = true;
      return labelCursor(tx);
    }
    async function lockItem(itemId: string) {
      const cursor = await lockLabels();
      const [ended] = await tx.query(sql.itemEndedAlone, itemId);
      return { cursor, ended };
    }
    async function use(subject: Subject, scopeKind: C.ApprovalScope["kind"], commandId: string, proof: Proof) {
      const [saved] = await tx.query(
        sql.challenge,
        proof.challengeId,
        ...owner(),
        JSON.stringify(subject),
        subject.expectedDigest,
      );
      if (!saved || !instant(saved.issuedAt) || !instant(saved.expiresAt)) refuse("challenge_closed");
      const [at] = await tx.query(clock);
      if (!at) throw new Error("Clock unavailable");
      const challenge = {
        challengeId: proof.challengeId,
        approvalId: subject.approvalId,
        aggregateDigest: subject.expectedDigest,
        issuedAt: saved.issuedAt,
        expiresAt: saved.expiresAt,
      };
      const result = policy.stepUpTransition(
        { tag: "issued", challenge },
        { type: "proof_received", proof, at, scopeKind },
      );
      if (!result.ok) refuse(result.error.rejected);
      if (
        result.value.state.tag !== "verified" ||
        !(
          await tx.query(
            sql.spend,
            proof.challengeId,
            commandId,
            JSON.stringify(proof, ["challengeId", "approvalId", "aggregateDigest", "method", "timeStep"]),
            at,
          )
        )[0]
      )
        refuse("challenge_closed");
    }
    function service(via: "agent-review" | "publication-rule") {
      const { actor } = repo;
      if (actor.kind !== "service" || actor.via !== undefined || actor.onBehalfOf !== undefined)
        refuse("invalid_request", "decision");
      return { ...actor, via };
    }
    async function approveAs<T>(
      input: C.ApprovalResponse,
      approver: C.ActorRef,
      mayApprove: (read: Reads, approval: sql.StoredApproval) => Promise<{ review: boolean | Review; answer: T }>,
    ) {
      const response = structuredClone(input);
      const { approvalId, expectedDigest, decision } = response;
      if (
        !C.validateApprovalResponse(response) ||
        decision !== "approve" ||
        response.citationRef !== undefined ||
        response.stepUpEvidenceRef !== undefined
      )
        refuse("invalid_request", "decision");
      const state = await lockApproval(approvalId);
      const read = reads(tx, project);
      const now = await read.approval(approvalId);
      if (!now) refuse("unknown_approval");
      await lockLabels();
      if ((await tx.query(sql.itemEnded, now.waiter.itemId))[0])
        refuse("stale_revision", "the item is over or stopping");
      // The machine still names the first reason, such as a late answer, when the project has stopped.
      const active = (await tx.query(projectActive))[0] === true;
      const { review, answer } = active ? await mayApprove(read, now) : { review: false, answer: null };
      const result = policy.approval(state, {
        type: "approve_without_owner",
        expectedDigest,
        nothingCritical: review === true,
        ...(typeof review === "object" && { review }),
      });
      if (!result.ok) refuse(result.error.rejected);
      await saveApproval(tx, project, result.value.state, approver, response);
      return { tag: result.value.state.tag, answer, approver, stored: now };
    }
    const { ownerInput, returns } = reads(tx, project);
    return {
      ownerInput,
      returns,
      /**
       * Makes room for the item's next approval, so that it never has two that could be answered or used. The newest
       * one is closed. It has to be one of `earlier`, which are all that the caller knows to come before the next one:
       * otherwise a later request came first. Gives the newest one as it is now.
       */
      async replace(itemId: string, earlier: readonly string[]) {
        const newest = async () => (await tx.query(sql.newestOfItem, itemId))[0];
        const found = await newest();
        const before = found === undefined ? null : await lockApproval(found);
        await lockItem(itemId);
        // Another request was faster. The next try sees its approval.
        if ((await newest()) !== found) throw new TransactionError("conflict");
        if (before === null || found === undefined) return null;
        if (!earlier.includes(found)) refuse("approval_conflict", "the item has a newer approval");
        const closed = policy.approval(before, { type: "digest_changed" });
        if (!closed.ok) return before;
        await saveApproval(tx, project, closed.value.state);
        return closed.value.state;
      },
      async open(input: Opening) {
        const { scope, bindingDigest, waiter: w, previousApprovalId, bundle } = structuredClone(input);
        const run = w.kind === "run" ? w : null;
        if (
          !isDeepStrictEqual(sql.waiter(w.itemId, run?.runId ?? null, run?.assignmentId ?? null), w) ||
          !C.validateDigest(bindingDigest) ||
          !C.validateApprovalScope(scope) ||
          !verifyApprovalScopeDigest(scope) ||
          (bundle !== undefined && !sql.validBundle(bundle, scope, project))
        )
          refuse("invalid_request", "approval");
        if (previousApprovalId !== undefined) await lockApproval(previousApprovalId);
        if ((await lockItem(w.itemId)).ended) refuse("stale_revision", "the item is over or stopping");
        // An item asks about one change at a time. With two open requests the owner could answer the one nobody waits for.
        if (scope.kind === "gate" && !run && (await tx.query(sql.gateWaits, w.itemId))[0])
          refuse("approval_conflict", "the item already waits for its owner");
        if (
          !(
            await tx.query(
              sql.open,
              project,
              scope.approvalId,
              w.itemId,
              run?.runId ?? null,
              run?.assignmentId ?? null,
              previousApprovalId ?? null,
              JSON.stringify(scope),
              bindingDigest,
              bundle ? JSON.stringify(bundle) : null,
            )
          )[0]
        )
          refuse("approval_conflict", "invalid predecessor or duplicate approval");
        opened.add(scope.approvalId);
      },
      async issue(challengeId: string, input: Subject) {
        const { variant, approvalId, expectedDigest } = input;
        if (!C.validateId(challengeId) || variant !== "approval") refuse("invalid_request", "challenge");
        const subject: Subject = { variant, approvalId, expectedDigest };
        const state = await lockApproval(approvalId);
        if (state.tag !== "pending") refuse("late_answer", "challenge subject");
        if (state.scope.scopeDigest !== expectedDigest) refuse("digest_mismatch", "challenge subject");
        const [issuedAt] = await tx.query(clock);
        if (!issuedAt) throw new Error("Clock unavailable");
        const { challenge } = policy.issueChallenge({
          challengeId,
          approvalId,
          aggregateDigest: expectedDigest,
          issuedAt,
        });
        await tx.query(
          sql.issue,
          project,
          challengeId,
          approvalId,
          ...owner(),
          JSON.stringify(subject),
          expectedDigest,
          issuedAt,
          challenge.expiresAt,
        );
        return challenge.expiresAt;
      },
      async decide(input: C.ApprovalResponse, eligible: boolean, evidence?: Proof) {
        const response = structuredClone(input);
        const proof = structuredClone(evidence);
        if (!C.validateApprovalResponse(response) || response.stepUpEvidenceRef !== proof?.challengeId)
          refuse("invalid_request", "decision");
        const { approvalId, expectedDigest, commandId } = response;
        const state = await lockApproval(approvalId);
        // The machine speaks first, so its own refusal reaches the caller. The proof is checked before anything is saved.
        const result = policy.approval(
          state,
          response.decision === "approve"
            ? { type: "approve", expectedDigest, approver: { eligible, stepUpVerified: !!proof } }
            : { type: "deny" },
        );
        if (!result.ok) refuse(result.error.rejected);
        if (proof?.method === "yes" && !(await tx.query(projectActive))[0]) refuse("step_up_required");
        if (proof) await use({ variant: "approval", approvalId, expectedDigest }, state.scope.kind, commandId, proof);
        await saveApproval(tx, project, result.value.state, repo.actor, response);
        return result.value.state.tag;
      },
      /**
       * The answer of a program under its own login. The record then names that program, and no challenge is involved.
       * `mayApprove` judges the approval as it stands under its lock, in this transaction.
       */
      async approveWithoutOwner(
        input: C.ApprovalResponse,
        mayApprove: (read: Reads, approval: sql.StoredApproval) => Promise<boolean | Review>,
      ) {
        if (
          repo.actor.onBehalfOf === undefined ||
          repo.actor.via === undefined ||
          repo.actor.via === "publication-rule"
        )
          refuse("invalid_request", "decision");
        const result = await approveAs(input, repo.actor, async (read, stored) => ({
          review: await mayApprove(read, stored),
          answer: null,
        }));
        return result.tag;
      },
      async approveByReview(
        input: C.ApprovalResponse,
        mayApprove: (read: Reads, approval: sql.StoredApproval) => Promise<AgentReview | null>,
      ) {
        return approveAs(input, service("agent-review"), async (read, stored) => {
          const answer = await mayApprove(read, stored);
          const rules = answer?.rules ?? [];
          return { review: rules.length ? { rules, checked: rules } : answer !== null, answer };
        });
      },
      async approveByPublicationRule(
        input: C.ApprovalResponse,
        mayApprove: (read: Reads, approval: sql.StoredApproval) => Promise<boolean>,
      ) {
        return approveAs(input, service("publication-rule"), async (read, stored) => {
          const publicationSteps = stored.state.scope.steps;
          if (
            publicationSteps.length !== 2 ||
            publicationSteps[0]?.action !== "git_push" ||
            (publicationSteps[1]?.action !== "open_pr" && publicationSteps[1]?.action !== "update_pr")
          )
            refuse("ineligible_approver", "publication steps");
          return { review: (await mayApprove(read, stored)) === true, answer: null };
        });
      },
      /**
       * Closes the request and records that its change goes back to the agent, in one transaction. So no crash leaves a
       * request that was sent back and can still be approved. `mayReturn` judges it as it stands under its lock.
       */
      async sendBack(
        input: C.ApprovalResponse,
        mayReturn: (read: Reads, approval: sql.StoredApproval) => Promise<boolean>,
        programMay?: (read: Reads, approval: sql.StoredApproval) => Promise<boolean>,
        showNext = false,
      ) {
        const response = structuredClone(input);
        const { approvalId, expectedDigest, decision, citationRef } = response;
        if (!C.validateApprovalResponse(response) || decision !== "deny" || !citationRef)
          refuse("invalid_request", "return");
        const state = await lockApproval(approvalId);
        const read = reads(tx, project);
        const now = await read.approval(approvalId);
        if (!now) refuse("unknown_approval");
        const { itemId } = now.waiter;
        if (state.tag !== "pending") refuse("late_answer", "return");
        if (state.scope.scopeDigest !== expectedDigest) refuse("digest_mismatch", "return");
        // Serialize the return number across all approvals of this item.
        if ((await lockItem(itemId)).ended) refuse("stale_revision", "the item is over or stopping");
        const { via } = repo.actor;
        if (
          !repo.owner &&
          (via === undefined ||
            repo.client?.origin !== "connector" ||
            !repo.actor.onBehalfOf ||
            !(await tx.query(projectActive))[0] ||
            !(await programMay?.(read, now)))
        )
          refuse("ineligible_approver", "return");
        if (!(await mayReturn(read, now))) refuse("invalid_request", "this change can't go back");
        const result = policy.approval(state, { type: "deny" });
        if (!result.ok) refuse(result.error.rejected);
        const number = (await read.returns(itemId)).length + 1;
        if (showNext && via !== undefined) refuse("invalid_request", "only the owner can ask to see the next version");
        const record: SentBack = {
          approvalId,
          citationRef,
          number,
          ...(via && { via }),
          ...(showNext && { showNext }),
        };
        if (!(await tx.query(save, project, "sent_back", approvalId, itemId, JSON.stringify(record)))[0])
          refuse("approval_conflict", "already sent back");
        await saveApproval(tx, project, result.value.state, repo.actor, response, true);
      },
      /** The review precedes the approval. Serialize with approval opening and every other return on the item. */
      async reviewReturn(
        request: C.ReviewReturnRequest,
        recordId: string,
        finding: {
          assignmentId: C.AssignmentId;
          headRevision: string;
          diffDigest: C.Digest;
          digest: C.Digest;
          size: number;
          provenance: C.Provenance;
          /** The kinds of objection, for the item's status. Their words stay in the finding. */
          objections: readonly string[];
        },
        verify: (read: Reads) => Promise<C.RunId | null>,
        joinLabels: LabelRules["joinLabels"],
      ) {
        const { projectId, itemId, stageId, traversalId, approvalId } = request;
        const { headRevision, diffDigest } = finding;
        const read = reads(tx, project);
        const { cursor, ended } = await lockItem(itemId);
        const item = await read.item(itemId);
        const current = item?.route.at(-1);
        if (
          ended !== false ||
          item?.status !== "running" ||
          current?.stageId !== stageId ||
          current.traversalId !== traversalId
        )
          return { result: "stale_revision" };
        const records = await read.shipRecords("assessment", approvalId);
        const [record] = records;
        if (
          records.length !== 1 ||
          !record ||
          typeof record !== "object" ||
          !("mayReturn" in record) ||
          record.mayReturn !== true ||
          !("assessment" in record) ||
          !C.validateGateAssessment(record.assessment) ||
          record.assessment.gateKind !== "ship" ||
          record.assessment.approvalId !== approvalId ||
          projectId !== project ||
          !isDeepStrictEqual(record.assessment.scope, { projectId, itemId, traversalId }) ||
          record.assessment.headRevision !== headRevision ||
          !("bundle" in record) ||
          !C.validateApprovalEvidenceBundle(record.bundle) ||
          !record.bundle.items.some(
            (entry) => entry.variant === "diff" && entry.ref.projectId === project && entry.digest === diffDigest,
          )
        )
          return { result: "invalid_request" };
        if ((await read.approval(approvalId)) || (await tx.query(sql.gateWaits, itemId))[0])
          return { result: "approval_conflict" };
        const runId = await verify(read);
        if (!runId) return { result: "stale_revision" };
        const number = (await read.returns(itemId)).length + 1;
        rejectNul(finding);
        const { assignmentId, provenance, digest, size, objections } = finding;
        const { labels, provenanceId } = provenance;
        if (
          !labels.untrusted ||
          provenance.sourceObjectId !== assignmentId ||
          !labels.uSources.includes(provenanceId) ||
          (labels.sensitive && !labels.sSources.includes(provenanceId))
        )
          refuse("invalid_request", "review finding");
        // Only now, under the project label lock, can we include everything the reviewer received.
        const first = await joinedLabels(tx, runId, labels, joinLabels);
        const other = (await read.review(itemId))?.other;
        const combined = other ? await joinedLabels(tx, other.runId, first, joinLabels) : first;
        if (await withheldFromWriter(tx, itemId, combined)) return { result: "not_needed" };
        const raised = combined.sensitive
          ? joinLabels(combined, { ...labels, sensitive: true, sSources: [provenanceId] })
          : combined;
        const artifact = await itemText(
          tx,
          {
            itemId,
            kind: "stage_finding",
            artifactId: recordId,
            provenance: { ...provenance, labels: raised },
            digest,
            size,
          },
          cursor,
        );
        const body = {
          ...request,
          headRevision,
          diffDigest,
          number,
          artifactId: recordId,
          digest,
          assignmentId,
          objections,
        } satisfies FindingReturnRecord &
          Pick<C.ChangeSummary, "headRevision" | "diffDigest"> & { objections: readonly string[] };
        if (!(await tx.query(save, project, "review_return", recordId, itemId, JSON.stringify(body)))[0])
          refuse("IDEMPOTENCY_CONFLICT");
        await appendEntries(tx, project, repo.actor, [], [artifact]);
        return { result: number };
      },
      /** The broker serializes on the operation before locking its approval. Keep the same order here. */
      async automaticReturn(
        request: C.StageRequest & { approvalId: string; operationId: string; dispatchAttemptId: string },
        recordId: string,
        finding: { digest: C.Digest; size: number; provenance: C.Provenance },
        verify: (
          read: Reads,
          body: unknown,
        ) => Promise<Record<string, JsonValue> | "ci_joined_head_unsupported" | null>,
      ) {
        const { itemId, approvalId, operationId, stageId, traversalId } = request;
        const changed = { result: "ci_evidence_changed" };
        if (held !== undefined || labelsHeld) refuse("lock_order", "operation after approval or labels");
        await tx.query(effects.serialize, project, operationId);
        const state = await lockApproval(approvalId);
        if (state.tag !== "approved" || state.scope.kind !== "gate") return changed;
        const { cursor, ended } = await lockItem(itemId);
        if (ended !== false || (await tx.query(sql.newestOfItem, itemId))[0] !== approvalId) return changed;
        const read = reads(tx, project);
        const item = await read.item(itemId);
        const current = item?.route.at(-1);
        if (current?.stageId !== stageId || current.traversalId !== traversalId) return changed;
        const approval = await read.approval(approvalId);
        const effect = await read.effect(operationId);
        if (
          !approval ||
          effect?.state !== "superseded_by_route" ||
          !isDeepStrictEqual(effect.proposal.scope, { projectId: project, itemId, traversalId })
        )
          return changed;
        const covered = state.scope.steps.every((step) => step.operationKey === effect.proposal.operationKey)
          ? { scope: state.scope, bindingDigest: approval.bindingDigest }
          : await carriedApproval(read, approval, effect, undefined);
        if (!covered || effect.bindingDigest !== covered.bindingDigest) return changed;
        // An early refusal never reserves the merge. A late one must have given its use back.
        const uses = await tx.query(effects.invocations, approvalId);
        const merge = covered.scope.steps.find((step) => step.action === "merge");
        if (
          !merge ||
          !covered.scope.steps.every((step) => {
            const use = uses.find((row) => row.stepScopeDigest === step.stepScopeDigest);
            return step === merge ? !use || use.state === "released" : use?.state === "consumed";
          })
        )
          return changed;
        const proof = await verify(read, effect.body);
        if (proof === "ci_joined_head_unsupported") return { result: proof };
        if (!proof) return changed;
        const number = (await read.returns(itemId)).length + 1;
        const [now] = await tx.query(clock);
        if (!now || !item?.ciWaitUntil || now >= Date.parse(item.ciWaitUntil)) return { result: "ci_wait_exhausted" };
        rejectNul(finding);
        const artifact = await itemText(
          tx,
          { ...finding, itemId, artifactId: recordId, kind: "stage_finding" },
          cursor,
        );
        const closed = policy.approval(state, { type: "digest_changed" });
        if (!closed.ok) refuse(closed.error.rejected);
        const assignmentId = artifact.provenance.sourceObjectId;
        if (!assignmentId) refuse("invalid_request", "a finding without its assignment");
        const record = {
          ...proof,
          ...request,
          number,
          artifactId: recordId,
          digest: artifact.digest,
          assignmentId,
        } satisfies FindingReturnRecord;
        if (!(await tx.query(save, project, "automatic_return", recordId, itemId, JSON.stringify(record)))[0])
          refuse("IDEMPOTENCY_CONFLICT");
        await saveApproval(tx, project, closed.value.state);
        await appendEntries(tx, project, repo.actor, [], [artifact]);
        return { result: number };
      },
      /** Takes an approval back. The broker locks the same row before it sends a step, so one of the two comes first. */
      async withdraw(approvalId: string, expectedDigest: C.Digest) {
        const state = await lockApproval(approvalId);
        if (state.tag !== "approved") refuse("late_answer", "withdrawal");
        if (state.scope.scopeDigest !== expectedDigest) refuse("digest_mismatch", "withdrawal");
        // Read again: what the locking statement saw of other tables can be older than the lock.
        const [now] = await tx.query(sql.read, approvalId);
        if (now?.startedSteps.length !== 0) refuse("operation_already_started");
        const result = policy.approval(state, { type: "revoked" });
        if (!result.ok) refuse(result.error.rejected);
        await saveApproval(tx, project, result.value.state);
        return result.value.state.tag;
      },
      async close(approvalId: string, type: "ttl_elapsed" | NonNullable<C.ApprovalView["voidCause"]>) {
        const result = policy.approval(await lockApproval(approvalId), { type });
        if (!result.ok) refuse(result.error.rejected);
        await saveApproval(tx, project, result.value.state);
        return result.value.state.tag;
      },
      /** The receipt of a command whose whole effect is this write. */
      apply: (request: CommandRequest, resultingRef: C.Ref) =>
        disposeWithin(tx, ctx, request, async () => ({ variant: "applied", resultingRef })),
      async release(receiptId: string, body: C.ReleaseReceipt) {
        if (!C.validateId(receiptId) || !C.validateReleaseReceipt(body) || C.checkRules(body).length)
          refuse("invalid_request", "release receipt");
        await tx.query(sql.release, project, receiptId, JSON.stringify(body));
      },
    };
  };
}
/** The one place where a stored approval changes. A waiting item learns of it in the same transaction. */
export async function saveApproval(
  tx: Tx,
  project: string,
  state: sql.ApprovalState,
  actor?: C.ActorRef,
  response?: C.ApprovalResponse,
  sentBack = false,
) {
  const { approvalId, scopeDigest } = state.scope;
  const [waiter] = await tx.query(
    sql.update,
    approvalId,
    state.tag,
    state.tag === "voided" ? state.cause : null,
    actor ? JSON.stringify(actor) : null,
    response ? JSON.stringify(response) : null,
    response?.stepUpEvidenceRef ?? null,
  );
  if (!waiter) refuse("approval_incomplete");
  if (state.tag !== "pending" && state.tag !== "approved") await tx.query(releaseFinished, waiter.itemId);
  // A use is not an answer. A run that waits has no receiver for its answer yet.
  if (waiter.kind !== "item" || state.tag === "pending" || state.tag === "consumed") return;
  // The item ended first, and an ended item takes no signals.
  if (state.tag === "voided" && state.cause === "item_cancelled") return;
  await enqueueIntent(tx, project, {
    kind: "dispatch",
    target: waiter.itemId,
    contract: "urn:factory:pipeline:PipelineApprovalResolved:1",
    dedupeKey: digest([approvalId, state.tag]),
    payload: {
      projectId: project,
      approvalId,
      scopeDigest,
      state: state.tag,
      ...(state.tag === "voided" ? { voidCause: state.cause } : {}),
      ...(sentBack && { sentBack: true }),
    },
  });
}
// A workflow retries conflicts, but nobody repeats what the owner typed.
const ATTEMPTS = 3;
type RecordApproval = ReturnType<typeof recordActivityWith<ReturnType<ReturnType<typeof bind>>>>;
function approvalIdentity(actor: C.ActorRef, request: Parameters<RecordApproval>[1], client?: C.ClientPrincipal) {
  return {
    ...request,
    input: {
      input: request.input,
      owner: principalKey(actor) ?? null,
      principal: client?.principalScopeId ?? null,
      session: client?.sessionId ?? null,
    },
  };
}

/** A service can replay a committed approval activity before gathering outside evidence. */
export function readApprovalResult(ctx: ProjectContext, request: Parameters<RecordApproval>[1]) {
  const repo = repository(ctx);
  return repo.run((tx) => priorAnswer(tx, approvalIdentity(repo.actor, request)));
}
/** `write` can run more than once, each time in a new transaction. */
export async function recordApproval(
  ctx: ProjectContext,
  request: Parameters<RecordApproval>[1],
  policy: Policy,
  write: Parameters<RecordApproval>[2],
  principal?: C.ClientPrincipal,
) {
  const client = structuredClone(principal);
  const { actor, chatOf } = repository(ctx);
  // Every write on an approval passes here. A chat only reads them.
  if (chatOf !== undefined) refuse("invalid_request", "approval");
  const record = recordActivityWith(bind(ctx, policy, client), "area_first");
  const identity = approvalIdentity(actor, request, client);
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await record(ctx, identity, write);
    } catch (error) {
      if (attempt >= ATTEMPTS || !(error instanceof TransactionError && error.code === "conflict")) throw error;
    }
  }
}
/** Approvals an item waits or waited for, newest change first. `after` is the last one of the page before. */
export function listApprovals(
  ctx: ProjectContext,
  { open, limit, after }: { open: boolean; limit: number; after?: { changedAt: number; approvalId: string } },
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 101) throw new Error("Invalid approval page");
  return repository(ctx).run((tx) =>
    tx.query(sql.list, open, after?.changedAt ?? null, after?.approvalId ?? null, limit),
  );
}
/** The approvals of an item that are pending, or approved and not used up. */
export function listOpenApprovals(ctx: ProjectContext, itemId: string) {
  return repository(ctx).run((tx) => tx.query(sql.openOfItem, itemId));
}
/** The challenge this session would answer, or null. Another session or person gets null too. */
export function readApprovalChallenge(ctx: ProjectContext, approvalId: string, client: C.ClientPrincipal) {
  const owner = challengeOwner(ctx, structuredClone(client));
  return repository(ctx).run(async (tx) => (await tx.query(sql.latestChallenge, approvalId, ...owner))[0] ?? null);
}
export function readReleaseReceipt(ctx: ProjectContext, id: string) {
  return repository(ctx).run(async (tx) => (await tx.query(sql.receipt, id))[0] ?? null);
}
