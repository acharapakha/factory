import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import type { Instant, Result } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { type RefusalCode, StorageRefusal } from "../errors.ts";
import * as sql from "../statements/approvals.ts";
import { clock } from "../statements/step-up.ts";
import { principalKey, type Tx } from "../transaction.ts";
import { recordActivityWith, repository } from "./activity.ts";

type Binding = { challengeId: string; approvalId: string; aggregateDigest: string };
type Proof = Binding & ({ method: "recovery" } | { method: "totp"; timeStep: number });
type Challenge = Binding & { issuedAt: Instant; expiresAt: Instant };
interface Subject {
  variant: "approval";
  approvalId: string;
  expectedDigest: C.Digest;
}
type Event =
  | { type: "approve"; expectedDigest: C.Digest; approver: { eligible: boolean; stepUpVerified: boolean } }
  | { type: "deny" | "ttl_elapsed" | NonNullable<C.ApprovalView["voidCause"]> };
type Transition<S> = Result<{ state: S }, { rejected: RefusalCode }>;
interface Policy {
  approval(state: sql.ApprovalState, event: Event): Transition<sql.ApprovalState>;
  issueChallenge(input: Omit<Challenge, "expiresAt">): { tag: string; challenge: Challenge };
  stepUpTransition(
    state: { tag: "issued"; challenge: Challenge },
    event: { type: "proof_received"; proof: Proof; at: Instant },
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
function bind(ctx: ProjectContext, policy: Policy, client?: C.ClientPrincipal) {
  const repo = repository(ctx);
  function owner() {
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
    async function use(subject: Subject, commandId: string, proof: Proof) {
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
      const result = policy.stepUpTransition({ tag: "issued", challenge }, { type: "proof_received", proof, at });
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
        if (state.tag !== "pending" || state.scope.scopeDigest !== expectedDigest)
          refuse("invalid_request", "challenge subject");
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
        if (proof) await use({ variant: "approval", approvalId, expectedDigest }, commandId, proof);
        await saveApproval(tx, result.value.state, repo.actor, response);
        return result.value.state.tag;
      },
      async close(approvalId: string, type: "ttl_elapsed" | NonNullable<C.ApprovalView["voidCause"]>) {
        const result = policy.approval(await lockApproval(approvalId), { type });
        if (!result.ok) refuse(result.error.rejected);
        await saveApproval(tx, result.value.state);
        return result.value.state.tag;
      },
      async release(receiptId: string, body: C.ReleaseReceipt) {
        if (!C.validateId(receiptId) || !C.validateReleaseReceipt(body) || C.checkRules(body).length)
          refuse("invalid_request", "release receipt");
        await tx.query(sql.release, project, receiptId, JSON.stringify(body));
      },
    };
  };
}
export async function saveApproval(
  tx: Tx,
  state: sql.ApprovalState,
  actor?: C.ActorRef,
  response?: C.ApprovalResponse,
) {
  if (
    !(
      await tx.query(
        sql.update,
        state.scope.approvalId,
        state.tag,
        state.tag === "voided" ? state.cause : null,
        actor ? JSON.stringify(actor) : null,
        response ? JSON.stringify(response) : null,
        response?.stepUpEvidenceRef ?? null,
      )
    )[0]
  )
    refuse("approval_incomplete");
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
export function readReleaseReceipt(ctx: ProjectContext, id: string) {
  return repository(ctx).run(async (tx) => (await tx.query(sql.receipt, id))[0] ?? null);
}
