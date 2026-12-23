import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { digest, verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import type { Instant, Result } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { type RefusalCode, StorageRefusal } from "../errors.ts";
import * as sql from "../statements/approvals.ts";
import { type SentBack, save } from "../statements/ship.ts";
import { clock } from "../statements/step-up.ts";
import { principalKey, type Tx } from "../transaction.ts";
import { recordActivityWith, repository } from "./activity.ts";
import { enqueueIntent } from "./outbox.ts";
import { type Reads, reads } from "./reads.ts";
import { type CommandRequest, disposeWithin } from "./receipts.ts";

type Binding = { challengeId: string; approvalId: string; aggregateDigest: string };
type Proof = Binding & ({ method: "recovery" | "yes" } | { method: "totp"; timeStep: number });
type Challenge = Binding & { issuedAt: Instant; expiresAt: Instant };
interface Subject {
  variant: "approval";
  approvalId: string;
  expectedDigest: C.Digest;
}
type Event =
  | { type: "approve"; expectedDigest: C.Digest; approver: { eligible: boolean; stepUpVerified: boolean } }
  | { type: "approve_without_owner"; expectedDigest: C.Digest; nothingCritical: boolean }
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
    async function lockApproval(id: string) {
      if (!opened.has(id)) {
        if (held !== undefined && held !== id) refuse("lock_order", "a second approval");
        held = id;
      }
      const [current] = await tx.query(sql.lock, id);
      if (!current) refuse("unknown_approval");
      return current.state;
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
    return {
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
        if ((await tx.query(sql.itemEndedAlone, w.itemId))[0]) refuse("stale_revision", "the item is over or stopping");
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
        mayApprove: (read: Reads, approval: sql.StoredApproval) => Promise<boolean>,
      ) {
        const response = structuredClone(input);
        const { approvalId, expectedDigest, decision } = response;
        if (
          repo.actor.onBehalfOf === undefined ||
          repo.actor.via === undefined ||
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
        if ((await tx.query(sql.itemEnded, now.waiter.itemId))[0])
          refuse("stale_revision", "the item is over or stopping");
        const nothingCritical = await mayApprove(read, now);
        const result = policy.approval(state, { type: "approve_without_owner", expectedDigest, nothingCritical });
        if (!result.ok) refuse(result.error.rejected);
        await saveApproval(tx, project, result.value.state, repo.actor, response);
        return result.value.state.tag;
      },
      /**
       * Closes the request and records that its change goes back to the agent, in one transaction. So no crash leaves a
       * request that was sent back and can still be approved. `mayReturn` judges it as it stands under its lock.
       */
      async sendBack(
        input: C.ApprovalResponse,
        mayReturn: (read: Reads, approval: sql.StoredApproval) => Promise<boolean>,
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
        // Two requests of one item could otherwise both see its last return as free.
        if ((await tx.query(sql.itemEndedAlone, itemId))[0]) refuse("stale_revision", "the item is over or stopping");
        if (!(await mayReturn(read, now))) refuse("invalid_request", "this change can't go back");
        const result = policy.approval(state, { type: "deny" });
        if (!result.ok) refuse(result.error.rejected);
        const number = (await read.sentBack(itemId)).length + 1;
        const record: SentBack = { approvalId, citationRef, number };
        if (!(await tx.query(save, project, "sent_back", approvalId, itemId, JSON.stringify(record)))[0])
          refuse("approval_conflict", "already sent back");
        await saveApproval(tx, project, result.value.state, repo.actor, response, true);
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
type RecordApproval = ReturnType<typeof recordActivityWith<ReturnType<ReturnType<typeof bind>>>>;
export function recordApproval(
  ctx: ProjectContext,
  request: Parameters<RecordApproval>[1],
  policy: Policy,
  write: Parameters<RecordApproval>[2],
  principal?: C.ClientPrincipal,
) {
  const client = structuredClone(principal);
  const { actor } = repository(ctx);
  return recordActivityWith(bind(ctx, policy, client), "area_first")(
    ctx,
    {
      ...request,
      input: {
        input: request.input,
        owner: principalKey(actor) ?? null,
        principal: client?.principalScopeId ?? null,
        session: client?.sessionId ?? null,
      },
    },
    write,
  );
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
