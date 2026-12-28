// The approval operations over storage and the owner's authenticator.
import { localConfirmation, localStepUp, type StepUpStore } from "@acharapakha/factory-connectors/stepup-local";
import {
  type ActorRef,
  type ClientPrincipal,
  type ProjectId,
  validateCommandId,
  validateId,
  validateInboxInput,
  validateIssueApprovalChallenge,
  validateProjectId,
  validateSendBackApproval,
  validateSubmitApprovalDecision,
  validateWithdrawApproval,
} from "@acharapakha/factory-contracts";
import { type ApprovalApiDeps, type ApprovalProblem, approvalApi } from "@acharapakha/factory-features/human-desk/api";
import { type openRepositories, stepUpStore } from "@acharapakha/factory-platform-db";
import type { ArtifactStore } from "@acharapakha/factory-ports/artifact-store";
import { type Binding, type CheckCommand, OperationProblem } from "./http.ts";
import type { ProjectReady } from "./readiness.ts";
import type { StepUpCredentials } from "./step-up.ts";

export interface ApprovalOptions {
  readonly repositories: Pick<ReturnType<typeof openRepositories>, "resolveScope">;
  /** The person of this installation. */
  readonly owner: ActorRef;
  /** Whether that person confirms a merge with a code, or with a plain yes. */
  readonly approvalCode: boolean;
  readonly ready: ProjectReady;
  /** The one project in which a program with its own login may approve what leaves the owner nothing to decide. */
  readonly passthrough: ProjectId | undefined;
  /** The paths that this project's file calls critical now. An open approval can be older. */
  readonly criticalPaths: readonly string[];
  /** Read for each check, so a new setup counts at once. Null while nothing is set up. */
  credentials(): Promise<StepUpCredentials | null>;
  /** Where the exact changes are kept. Without it nobody can read them here, and that operation is not bound. */
  readonly files?: Pick<ArtifactStore, "get"> | undefined;
  readonly servingBuild: string;
}

type Answer<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ApprovalProblem };
async function send<T>(answer: Promise<Answer<T>>): Promise<T> {
  const result = await answer;
  if (!result.ok) throw new OperationProblem(result.error);
  return result.value;
}

function command<T>(input: unknown, valid: (payload: unknown) => payload is T, check: CheckCommand | undefined) {
  if (
    typeof input !== "object" ||
    input === null ||
    !("commandId" in input && "schemaId" in input && "payload" in input)
  )
    throw new OperationProblem("invalid_request");
  const { commandId, schemaId, payload } = input;
  const expectedRevision = "expectedRevision" in input ? input.expectedRevision : undefined;
  if (
    !validateCommandId(commandId) ||
    typeof schemaId !== "string" ||
    !valid(payload) ||
    !(expectedRevision === undefined || validateId(expectedRevision))
  )
    throw new OperationProblem("invalid_request");
  return {
    commandId,
    schemaId,
    payload,
    ...(check && { check }),
    ...(expectedRevision === undefined ? {} : { expectedRevision }),
  };
}

export function approvalBindings({
  repositories,
  owner,
  approvalCode,
  ready,
  passthrough,
  criticalPaths,
  credentials,
  files,
  servingBuild,
}: ApprovalOptions): readonly Binding[] {
  const deps: ApprovalApiDeps = {
    resolve: (principal, ref) => repositories.resolveScope(principal, ref),
    owner,
    approvalCode: (projectId) => approvalCode || !ready(projectId),
    passthrough: (projectId) => projectId === passthrough,
    criticalPaths: (projectId) => (projectId === passthrough ? criticalPaths : []),
    async stepUp(scope, method) {
      const own: { store: StepUpStore; now(): number; monotonicNow(): number } = stepUpStore(scope);
      if (method === "yes") return localConfirmation(own);
      const secret = await credentials().catch(() => null);
      return secret && localStepUp({ ...secret, ...own });
    },
    files,
    servingBuild,
  };
  const api = approvalApi(deps);
  const caller = (principal: ClientPrincipal, { projectId }: Readonly<Record<string, string>>) => {
    if (!validateProjectId(projectId)) throw new OperationProblem("invalid_request");
    return { principal, projectId } satisfies { principal: ClientPrincipal; projectId: ProjectId };
  };
  return [
    ["GetApproval", (principal, _input, params) => send(api.get(caller(principal, params), params.id ?? ""))],
    ...(files
      ? [
          [
            "GetEntryEvidence",
            (principal, _input, params) =>
              send(api.readChange(caller(principal, params), params.entryId ?? "", params.id ?? "")),
          ] satisfies Binding,
        ]
      : []),
    [
      "GetInbox",
      (principal, input, params) => {
        if (!validateInboxInput(input)) throw new OperationProblem("invalid_request");
        return send(api.inbox(caller(principal, params), input));
      },
    ],
    [
      "IssueApprovalChallenge",
      (principal, input, params, _stepUp, check) =>
        send(
          api.issueChallenge(
            caller(principal, params),
            params.id ?? "",
            command(input, validateIssueApprovalChallenge, check),
          ),
        ),
    ],
    [
      "GetApprovalChallenge",
      (principal, _input, params) => send(api.readChallenge(caller(principal, params), params.id ?? "")),
    ],
    ["GetApprovalMark", (principal, _input, params) => send(api.readMark(caller(principal, params), params.id ?? ""))],
    [
      "GetApprovalQuestion",
      (principal, _input, params) => send(api.readQuestion(caller(principal, params), params.id ?? "")),
    ],
    [
      "GetApprovalReturns",
      (principal, _input, params) => send(api.readReturns(caller(principal, params), params.id ?? "")),
    ],
    [
      "SendBackApproval",
      (principal, input, params, _stepUp, check) =>
        send(api.sendBack(caller(principal, params), params.id ?? "", command(input, validateSendBackApproval, check))),
    ],
    [
      "SubmitApprovalDecision",
      (principal, input, params, stepUp, check) =>
        send(
          api.decide(
            caller(principal, params),
            params.id ?? "",
            command(input, validateSubmitApprovalDecision, check),
            stepUp,
          ),
        ),
    ],
    [
      "WithdrawApproval",
      (principal, input, params, _stepUp, check) =>
        send(api.withdraw(caller(principal, params), params.id ?? "", command(input, validateWithdrawApproval, check))),
    ],
  ];
}
