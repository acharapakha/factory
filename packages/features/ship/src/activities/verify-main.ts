import {
  type AcceptedRevision,
  ActivityContractError,
  type GateAssessment,
  type MainVerification,
  type MainVerificationRequest,
  validateInstant,
} from "@acharapakha/factory-contracts";
import { type CheckResult, classifyMainFailure } from "@acharapakha/factory-domain/decisions";
import {
  type CheckEvidence,
  type ChecksSummary,
  type CodeHost,
  type CodeHostRepo,
  GIT_OBJECT_ID,
  hasFailed,
} from "@acharapakha/factory-ports/code-host";
import { asyncLocalStorage } from "@temporalio/activity";
import { parseBranchTarget } from "./accept.ts";

type Target = AcceptedRevision["target"];
export interface MainStore {
  readMain(
    input: MainVerificationRequest,
  ): Promise<{ scope: GateAssessment["scope"]; target: Target; proof: { body: unknown } | null } | null>;
  keepProof(ref: string, body: Target & { time: string }): Promise<unknown>;
}
type MainEvidence =
  | { kind: "available"; head: readonly (CheckResult & { checkRunId: number })[]; base: readonly CheckResult[] }
  | (Extract<CheckEvidence, { kind: "unavailable" }> & { checkRunId?: number });

export interface MainHost extends Pick<CodeHost, "getChecks"> {
  system: string;
  readEvidence?(repo: CodeHostRepo, checks: ChecksSummary): Promise<MainEvidence | null>;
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

async function evidenceFor(host: MainHost, repo: CodeHostRepo, checks: ChecksSummary) {
  if (!host.readEvidence) return null;
  // A slow log read must leave time to return the failure we already know about.
  const info = asyncLocalStorage.getStore()?.info;
  const remaining = info && info.scheduledTimestampMs + info.scheduleToCloseTimeoutMs - Date.now() - 1000;
  if (remaining !== undefined && remaining <= 0) return null;
  const late = Promise.withResolvers<null>();
  const timer = remaining === undefined ? undefined : setTimeout(late.resolve, remaining, null);
  try {
    return await Promise.race([host.readEvidence(repo, checks), late.promise]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function red(name: string, cause: ReturnType<typeof classifyMainFailure>): MainVerification {
  const check = name
    .replace(/[^A-Za-z0-9._~-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 128 - "main_red_before:".length);
  return { variant: "failed", check: check || "check", cause };
}

async function failure(host: MainHost, repo: CodeHostRepo, checks: ChecksSummary): Promise<MainVerification> {
  const { entries, failedSuites = [] } = checks;
  const failed = entries.filter(hasFailed);
  const first = failed.find((entry) => !replaced(entry));
  if (!first) {
    if (failedSuites.some((suite) => !replaced(suite))) return red("suite", "unknown");
    return failed.length || failedSuites.length ? { variant: "pending" } : red("check", "unknown");
  }
  if (
    first.kind !== "check_run" ||
    first.conclusion !== "failure" ||
    !first.checkRunId ||
    !first.appId ||
    !first.suiteId
  )
    return red(first.name, "unknown");
  const evidence = await evidenceFor(host, repo, checks);
  const selected = (id: number) =>
    failed.find((entry) => entry.kind === "check_run" && entry.conclusion === "failure" && entry.checkRunId === id);
  if (evidence?.kind === "available") {
    const job = evidence.head[0];
    if (job && selected(job.checkRunId)?.name === job.name)
      return red(job.name, classifyMainFailure(evidence.head, evidence.base));
  } else if (evidence?.reason === "base_failed") {
    const job = evidence.checkRunId === undefined ? first : selected(evidence.checkRunId);
    if (job) return red(job.name, "broken_before");
  }
  return red(first.name, "unknown");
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
  if (overall === "failed") return failure(host, parsed.repo, result.value);
  if (overall !== "green") return { variant: overall };
  return proved(target, await store.keepProof(input.revisionRef, { ...target, time: new Date().toISOString() }));
}
