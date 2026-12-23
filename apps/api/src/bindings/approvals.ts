// The approval operations over storage and the owner's authenticator.
import { localStepUp, type StepUpStore } from "@acharapakha/factory-connectors/stepup-local";
import {
  type ActorRef,
  type ClientPrincipal,
  type ProjectId,
  validateCommandId,
  validateId,
  validateInboxInput,
  validateIssueApprovalChallenge,
  validateProjectId,
  validateSubmitApprovalDecision,
} from "@acharapakha/factory-contracts";
import { type ApprovalApiDeps, type ApprovalProblem, approvalApi } from "@acharapakha/factory-features/human-desk/api";
import { type openRepositories, stepUpStore } from "@acharapakha/factory-platform-db";
import { type Binding, OperationProblem } from "./http.ts";
import type { StepUpCredentials } from "./step-up.ts";

export interface ApprovalOptions {
  readonly repositories: Pick<ReturnType<typeof openRepositories>, "resolveScope">;
  /** The person who set up the authenticator. */
  readonly owner: ActorRef;
  /** Read for each check, so a new setup counts at once. Null while nothing is set up. */
  credentials(): Promise<StepUpCredentials | null>;
  readonly servingBuild: string;
}

type Answer<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: ApprovalProblem };
async function send<T>(answer: Promise<Answer<T>>): Promise<T> {
  const result = await answer;
  if (!result.ok) throw new OperationProblem(result.error);
  return result.value;
}

function command<T>(input: unknown, valid: (payload: unknown) => payload is T) {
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
  return { commandId, schemaId, payload, ...(expectedRevision === undefined ? {} : { expectedRevision }) };
}

export function approvalBindings({
  repositories,
  owner,
  credentials,
  servingBuild,
}: ApprovalOptions): readonly Binding[] {
  const deps: ApprovalApiDeps = {
    resolve: (principal, ref) => repositories.resolveScope(principal, ref),
    owner,
    async stepUp(scope) {
      const secret = await credentials();
      if (!secret) return null;
      const { store, now, monotonicNow }: { store: StepUpStore; now(): number; monotonicNow(): number } =
        stepUpStore(scope);
      return localStepUp({ seed: secret.seed, recoveryHashes: secret.recoveryHashes, store, now, monotonicNow });
    },
    servingBuild,
  };
  const api = approvalApi(deps);
  const caller = (principal: ClientPrincipal, { projectId }: Readonly<Record<string, string>>) => {
    if (!validateProjectId(projectId)) throw new OperationProblem("invalid_request");
    return { principal, projectId } satisfies { principal: ClientPrincipal; projectId: ProjectId };
  };
  return [
    ["GetApproval", (principal, _input, params) => send(api.get(caller(principal, params), params.id ?? ""))],
    [
      "GetInbox",
      (principal, input, params) => {
        if (!validateInboxInput(input)) throw new OperationProblem("invalid_request");
        return send(api.inbox(caller(principal, params), input));
      },
    ],
    [
      "IssueApprovalChallenge",
      (principal, input, params) =>
        send(
          api.issueChallenge(
            caller(principal, params),
            params.id ?? "",
            command(input, validateIssueApprovalChallenge),
          ),
        ),
    ],
    [
      "GetApprovalChallenge",
      (principal, _input, params) => send(api.readChallenge(caller(principal, params), params.id ?? "")),
    ],
    [
      "SubmitApprovalDecision",
      (principal, input, params, stepUp) =>
        send(
          api.decide(
            caller(principal, params),
            params.id ?? "",
            command(input, validateSubmitApprovalDecision),
            stepUp,
          ),
        ),
    ],
  ];
}
