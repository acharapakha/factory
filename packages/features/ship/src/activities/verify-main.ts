import {
  type AcceptedRevision,
  ActivityContractError,
  type GateAssessment,
  type MainVerification,
  type MainVerificationRequest,
  validateInstant,
} from "@acharapakha/factory-contracts";
import { type ChecksSummary, type CodeHost, GIT_OBJECT_ID, hasFailed } from "@acharapakha/factory-ports/code-host";
import { parseBranchTarget } from "./accept.ts";

type Target = AcceptedRevision["target"];
export interface MainStore {
  readMain(
    input: MainVerificationRequest,
  ): Promise<{ scope: GateAssessment["scope"]; target: Target; proof: { body: unknown } | null } | null>;
  keepProof(ref: string, body: Target & { time: string }): Promise<unknown>;
}
export interface MainHost extends Pick<CodeHost, "getChecks"> {
  system: string;
}

function invalid(field: string): never {
  throw new ActivityContractError("invalid_request", "gate.verifyMain.v1", [field]);
}

function proved(target: Target, body: unknown): MainVerification {
  if (
    typeof body !== "object" ||
    body === null ||
    !("revision" in body) ||
    body.revision !== target.revision ||
    !("system" in body) ||
    body.system !== target.system ||
    !("object" in body) ||
    body.object !== target.object ||
    !("time" in body) ||
    !validateInstant(body.time)
  )
    invalid("proof");
  return { variant: "passed" };
}

const replaced = ({ conclusion }: { conclusion: string | null }) =>
  conclusion === "cancelled" || conclusion === "stale";

function failure({ entries, failedSuites = [] }: ChecksSummary): MainVerification {
  const failed = entries.filter(hasFailed);
  const first = failed.find((entry) => !replaced(entry));
  if (first) {
    const check = first.name
      .replace(/[^A-Za-z0-9._~-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 119);
    return { variant: "failed", check: check || "check" };
  }
  if (failedSuites.some((suite) => !replaced(suite))) return { variant: "failed", check: "suite" };
  return failed.length || failedSuites.length ? { variant: "pending" } : { variant: "failed", check: "check" };
}

export async function verifyMain(
  store: MainStore,
  host: MainHost | undefined,
  input: MainVerificationRequest,
): Promise<MainVerification> {
  const data = await store.readMain(input);
  if (
    !data ||
    data.scope.projectId !== input.projectId ||
    data.scope.itemId !== input.itemId ||
    data.scope.traversalId !== input.traversalId
  )
    invalid("revisionRef");
  const { target, proof } = data;
  const parsed = parseBranchTarget(target.object);
  if (!parsed || !GIT_OBJECT_ID.test(target.revision)) invalid("target");
  if (host && target.system !== host.system) return { variant: "unavailable" };
  if (proof) return proved(target, proof.body);
  if (!host) return { variant: "unavailable" };
  let result: Awaited<ReturnType<MainHost["getChecks"]>>;
  try {
    result = await host.getChecks(parsed.repo, target.revision, parsed.branch);
  } catch {
    return { variant: "unavailable" };
  }
  if (!result.ok || result.value.headSha !== target.revision) return { variant: "unavailable" };
  const { overall } = result.value;
  if (overall === "failed") return failure(result.value);
  if (overall !== "green") return { variant: overall };
  return proved(target, await store.keepProof(input.revisionRef, { ...target, time: new Date().toISOString() }));
}
