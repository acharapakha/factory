import { isDeepStrictEqual } from "node:util";
import * as C from "@acharapakha/factory-contracts";
import { digest, verifyApprovalScopeDigest } from "@acharapakha/factory-contracts/digest";
import type { Instant, Result } from "@acharapakha/factory-contracts/kernel";
import type { ProjectContext } from "../bindings.ts";
import { instanceProject } from "../directory.ts";
import * as sql from "../statements/approvals.ts";
import { clock } from "../statements/step-up.ts";
import { principalKey, type Tx } from "../transaction.ts";
import { recordActivityWith, repository } from "./activity.ts";
import { enqueueIntent } from "./outbox.ts";
import { type AppliedCommand, applyCommand } from "./receipts.ts";

type Binding = { challengeId: string; approvalId: string; aggregateDigest: string };
type Proof = Binding & ({ method: "recovery" } | { method: "totp"; timeStep: number });
type Challenge = Binding & { issuedAt: Instant; expiresAt: Instant };
type Subject =
  | { variant: "approval"; approvalId: string; expectedDigest: C.Digest }
  | (Extract<C.IssueSettingsChallenge | C.IssueInstanceSettingsChallenge, { variant: "privileged_grant" }> & {
      keyId: C.SettingsKey;
      valueDigest: C.Digest;
    });
type Event =
  | { type: "approve"; expectedDigest: C.Digest; approver: { eligible: boolean; stepUpVerified: boolean } }
  | { type: "deny" | "ttl_elapsed" | NonNullable<C.ApprovalView["voidCause"]> };
type Transition<S> = Result<{ state: S }, { rejected: string }>;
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
    throw new Error("Invalid challenge owner");
  return [key, client.principalScopeId, client.sessionId] as const;
}
function bind(ctx: ProjectContext, policy: Policy, client?: C.ClientPrincipal) {
  const repo = repository(ctx);
  const owner = () => challengeOwner(ctx, client);
  return (tx: Tx, project: string) => {
    async function lockApproval(id: string) {
      const [current] = await tx.query(sql.lock, id);
      if (!current) throw new Error("Unknown approval");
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
      if (!saved || !instant(saved.issuedAt) || !instant(saved.expiresAt)) throw new Error("challenge_closed");
      const [at] = await tx.query(clock);
      if (!at) throw new Error("Clock unavailable");
      const challenge = {
        challengeId: proof.challengeId,
        approvalId: subject.variant === "approval" ? subject.approvalId : subject.targetCommandId,
        aggregateDigest: subject.expectedDigest,
        issuedAt: saved.issuedAt,
        expiresAt: saved.expiresAt,
      };
      const result = policy.stepUpTransition({ tag: "issued", challenge }, { type: "proof_received", proof, at });
      if (!result.ok) throw new Error(result.error.rejected);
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
        throw new Error("challenge_closed");
      return at;
    }
    return {
      async open(input: Opening) {
        const { scope, bindingDigest, waiter: w, previousApprovalId, bundle } = structuredClone(input);
        const run = w.kind === "run" ? w : null;
        if (
          !isDeepStrictEqual(sql.waiter(w.itemId, run?.runId ?? null, run?.assignmentId ?? null), w) ||
          !C.validateDigest(bindingDigest) ||
          !verifyApprovalScopeDigest(scope) ||
          (bundle !== undefined && !sql.validBundle(bundle, scope, project))
        )
          throw new Error("Invalid approval");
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
          throw new Error("Invalid predecessor or duplicate approval");
      },
      async issue(challengeId: string, input: Subject) {
        const subject = structuredClone(input);
        const id = subject.variant === "approval" ? subject.approvalId : null;
        if (!C.validateId(challengeId) || !C.validateDigest(subject.expectedDigest))
          throw new Error("Invalid challenge");
        if (subject.variant === "approval") {
          const state = await lockApproval(subject.approvalId);
          if (state.tag !== "pending" || state.scope.scopeDigest !== subject.expectedDigest)
            throw new Error("Invalid challenge subject");
        } else {
          const { keyId, valueDigest, ...request } = subject;
          if (
            !C.validateSettingsKey(keyId) ||
            !C.validateDigest(valueDigest) ||
            !(project === instanceProject
              ? C.validateIssueInstanceSettingsChallenge(request)
              : C.validateIssueSettingsChallenge(request))
          )
            throw new Error("Invalid grant subject");
        }
        const [issuedAt] = await tx.query(clock);
        if (!issuedAt) throw new Error("Clock unavailable");
        const result = policy.issueChallenge({
          challengeId,
          approvalId: subject.variant === "approval" ? subject.approvalId : subject.targetCommandId,
          aggregateDigest: subject.expectedDigest,
          issuedAt,
        });
        await tx.query(
          sql.issue,
          project,
          challengeId,
          id,
          ...owner(),
          JSON.stringify(subject),
          subject.expectedDigest,
          issuedAt,
          result.challenge.expiresAt,
        );
        return result.challenge.expiresAt;
      },
      async decide(input: C.ApprovalResponse, eligible: boolean, evidence?: Proof) {
        const response = structuredClone(input);
        const proof = structuredClone(evidence);
        if (!C.validateApprovalResponse(response) || response.stepUpEvidenceRef !== proof?.challengeId)
          throw new Error("Invalid decision");
        const { approvalId, expectedDigest, commandId } = response;
        const state = await lockApproval(approvalId);
        if (state.scope.scopeDigest !== expectedDigest) throw new Error("digest_mismatch");
        if (proof && state.tag !== "pending") throw new Error("challenge_closed");
        if (proof) await use({ variant: "approval", approvalId, expectedDigest }, commandId, proof);
        const result = policy.approval(
          state,
          response.decision === "approve"
            ? { type: "approve", expectedDigest, approver: { eligible, stepUpVerified: !!proof } }
            : { type: "deny" },
        );
        if (!result.ok) throw new Error(result.error.rejected);
        await saveApproval(tx, project, result.value.state, repo.actor, response);
        return result.value.state.tag;
      },
      async close(approvalId: string, type: "ttl_elapsed" | NonNullable<C.ApprovalView["voidCause"]>) {
        const result = policy.approval(await lockApproval(approvalId), { type });
        if (!result.ok) throw new Error(result.error.rejected);
        await saveApproval(tx, project, result.value.state);
        return result.value.state.tag;
      },
      async grant(
        grantId: string,
        input: Extract<Subject, { variant: "privileged_grant" }>,
        citation: C.Citation,
        evidence: Proof,
      ) {
        const [subject, c, proof] = structuredClone([input, citation, evidence] as const);
        if (
          !C.validateId(grantId) ||
          !C.validateCitation(c) ||
          c.citationId !== subject.citationRef ||
          c.projectId !== (project === instanceProject ? "_instance" : project)
        )
          throw new Error("Invalid grant citation");
        await use(subject, subject.targetCommandId, proof);
        if (!(await tx.query(sql.grant, grantId, proof.challengeId, JSON.stringify(c)))[0])
          throw new Error("Invalid grant citation");
      },
      /** The receipt of a command whose whole effect is this write. */
      apply: (command: AppliedCommand) => applyCommand(tx, ctx, command),
      async release(receiptId: string, body: C.ReleaseReceipt) {
        if (!C.validateId(receiptId) || !C.validateReleaseReceipt(body) || C.checkRules(body).length)
          throw new Error("Invalid release receipt");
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
  if (!waiter) throw new Error("Incomplete approval");
  // A use is not an answer. A run that waits has no receiver for its answer yet.
  if (waiter.kind !== "item" || state.tag === "pending" || state.tag === "consumed") return;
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
  return recordActivityWith(bind(ctx, policy, client))(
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
export function readApproval(ctx: ProjectContext, approvalId: string) {
  return repository(ctx).run(async (tx) => (await tx.query(sql.read, approvalId))[0] ?? null);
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
/** The challenge this session would answer, or null. Another session or person gets null too. */
export function readApprovalChallenge(ctx: ProjectContext, approvalId: string, client: C.ClientPrincipal) {
  const owner = challengeOwner(ctx, structuredClone(client));
  return repository(ctx).run(async (tx) => (await tx.query(sql.latestChallenge, approvalId, ...owner))[0] ?? null);
}
export function readReleaseReceipt(ctx: ProjectContext, id: string) {
  return repository(ctx).run(async (tx) => (await tx.query(sql.receipt, id))[0] ?? null);
}
