import { randomUUID } from "node:crypto";
import {
  type ApprovalQuestion,
  type ApprovalView,
  type ClientPrincipal,
  type CommandId,
  type CommandReceipt,
  type ProjectId,
  validateCommandId,
  validateProjectId,
} from "@acharapakha/factory-contracts";
import { commandKey, digest } from "@acharapakha/factory-contracts/digest";
import type { createClient } from "@acharapakha/factory-contracts/sdk";

type StepUp = { readonly challengeId: string; readonly proof: string };
export type Binding = readonly [
  string,
  (caller: ClientPrincipal, input: unknown, params: Readonly<Record<string, string>>, proof?: StepUp) => unknown,
];
export type Problem = new (
  code:
    | "access_denied"
    | "invalid_request"
    | "IDEMPOTENCY_CONFLICT"
    | "stale_revision"
    | "cursor_expired"
    | "POLICY_STORE_UNAVAILABLE",
) => Error;

type Client = ReturnType<typeof createClient>;
type Command = Parameters<Client["issueApprovalChallenge"]>[1] | Parameters<Client["submitApprovalDecision"]>[1];
type Decision = "approved" | "denied";
type Issued = ApprovalQuestion & { readonly expectedDigest: string };
const TTL = 5 * 60_000;

/** The receipts of every kind of command, and whose replies a test wants lost. */
export function commandReceipts() {
  return {
    receipts: new Map<string, CommandReceipt>(),
    lostReplies: new Set<string>(),
    receiptKey: (caller: ClientPrincipal, projectId: ProjectId, commandId: CommandId) =>
      commandKey({
        variant: "project",
        instanceId: caller.actor.instanceId,
        projectId,
        principalScopeId: caller.principalScopeId,
        commandId,
      }),
  };
}
export type Receipts = ReturnType<typeof commandReceipts>;

export function approvalCommands(
  now: () => number,
  view: (id: string, result?: Decision) => ApprovalView | undefined,
  OperationProblem: Problem,
  { receipts, lostReplies, receiptKey }: Receipts,
) {
  const decisions = new Map<string, { state: Decision; at: string }>();
  const challenges = new Map<string, Issued>();

  const card = (id = "") => view(id, decisions.get(id)?.state);
  const challengeKey = (caller: ClientPrincipal, approvalId: string) => JSON.stringify([caller.sessionId, approvalId]);

  function question(caller: ClientPrincipal, id = ""): ApprovalQuestion | undefined {
    const current = card(id);
    const issued = challenges.get(challengeKey(caller, id));
    if (!current || !issued) return;
    const { expectedDigest, ...answer } = issued;
    if (answer.state !== "issued") return answer;
    if (Date.parse(answer.expiresAt) <= now()) return { ...answer, state: "expired" };
    if (current.state !== "pending" || expectedDigest !== current.scope.scopeDigest)
      return { ...answer, state: "cancelled" };
    return answer;
  }

  function write(operationName: "IssueApprovalChallenge" | "SubmitApprovalDecision"): Binding {
    return [
      operationName,
      (caller, input, { id = "" }, proof) => {
        // The router has already checked the envelope, operation schema and step-up headers.
        const { commandId, schemaId, expectedRevision, payload } = input as Command;
        const current = card(id);
        if (!current) return;
        const { projectId, scope, revision } = current;
        const target = scope.approvalId;
        const key = receiptKey(caller, projectId, commandId);
        const normalizedInputDigest = digest({
          operationName,
          target,
          preconditions: { expectedRevision: expectedRevision ?? null },
          payload: { ...payload },
        });
        const saved = receipts.get(key);
        if (saved) {
          if (saved.normalizedInputDigest !== normalizedInputDigest) throw new OperationProblem("IDEMPOTENCY_CONFLICT");
          return saved;
        }
        if (
          payload.expectedDigest !== scope.scopeDigest ||
          (expectedRevision !== undefined && expectedRevision !== revision) ||
          current.state !== "pending" ||
          !current.actions.some(({ operationId }) => operationId === operationName)
        )
          throw new OperationProblem("stale_revision");

        // This handler is synchronous. The decision and its receipt are visible together.
        const at = now();
        const session = challengeKey(caller, id);
        if (!("decision" in payload)) {
          challenges.set(session, {
            projectId,
            approvalId: target,
            challengeId: randomUUID(),
            method: "yes",
            expiresAt: new Date(at + TTL).toISOString(),
            state: "issued",
            expectedDigest: payload.expectedDigest,
          });
        } else {
          if (payload.decision === "approve") {
            if (!proof) throw new OperationProblem("invalid_request");
            const issued = challenges.get(session);
            if (!issued || question(caller, id)?.state !== "issued" || proof.challengeId !== issued.challengeId)
              throw new OperationProblem("access_denied");
            if (proof.proof !== "yes") throw new OperationProblem("invalid_request");
            challenges.set(session, { ...issued, state: "verified" });
          }
          decisions.set(id, {
            state: payload.decision === "approve" ? "approved" : "denied",
            at: new Date(at).toISOString(),
          });
        }
        const { actor, principalScopeId } = caller;
        const receipt: CommandReceipt = {
          instanceId: actor.instanceId,
          projectId,
          commandId,
          principalScopeId,
          operationName,
          normalizedInputDigest,
          originalSchemaId: schemaId,
          actor,
          acceptedAt: new Date(at).toISOString(),
          disposition: "applied",
          causation: { variant: "request", requestId: commandId, correlationId: commandId },
          servingBuild: "stand-in",
          resultingRef: {
            projectId,
            kind: "approval",
            id: target,
            schemaId: "urn:factory:human-desk:ApprovalView:1",
            labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
            provenanceRef: current.provenanceRef,
          },
        };
        receipts.set(key, receipt);
        // The router closes the socket on a non-problem error. The receipt is already stored.
        if (lostReplies.delete(commandId)) throw new Error("Scripted lost reply");
        return receipt;
      },
    ];
  }

  const bindings: Binding[] = [
    [
      "GetCommand",
      (caller, _input, { projectId, commandId }) => {
        if (validateProjectId(projectId) && validateCommandId(commandId))
          return receipts.get(receiptKey(caller, projectId, commandId));
      },
    ],
    ["GetApprovalQuestion", (caller, _input, { id }) => question(caller, id)],
    write("IssueApprovalChallenge"),
    write("SubmitApprovalDecision"),
  ];
  return {
    card,
    changedAt: (id: string) => decisions.get(id)?.at,
    bindings,
  };
}
