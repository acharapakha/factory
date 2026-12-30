import {
  type AcceptedRevision,
  ActivityContractError,
  type GateAssessment,
  type MainVerification,
  type MainVerificationRequest,
  type RepairVerification,
  type RepairVerificationRequest,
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
  readRepair(input: RepairVerificationRequest): Promise<"waiting" | "failed" | { target: Target; proof: unknown }>;
  keepProof(
    ref: string,
    body: Target & { time: string; repairItemId?: string; repairRevision?: string; greenRevision?: string },
  ): Promise<unknown>;
}
type MainEvidence =
  | { kind: "available"; head: readonly (CheckResult & { checkRunId: number })[]; base: readonly CheckResult[] }
  | (Extract<CheckEvidence, { kind: "unavailable" }> & { checkRunId?: number });

export interface MainHost extends Pick<CodeHost, "getChecks"> {
  system: string;
  includesCommit?(repo: CodeHostRepo, branch: string, base: string, head: string): Promise<boolean | null>;
  readEvidence?(repo: CodeHostRepo, checks: ChecksSummary): Promise<MainEvidence | null>;
}

function invalid(field: string): never {
  throw new ActivityContractError("invalid_request", "gate.verifyMain.v1", [field]);
}

function validProof(target: Target, body: unknown): body is Target & { time: string } {
  return (
    typeof body === "object" &&
    body !== null &&
    "revision" in body &&
    body.revision === target.revision &&
    "system" in body &&
    body.system === target.system &&
    "object" in body &&
    body.object === target.object &&
    "time" in body &&
    validateInstant(body.time)
  );
}

function proved(target: Target, body: unknown): MainVerification {
  if (!validProof(target, body)) invalid("proof");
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

function red(
  name: string,
  cause: ReturnType<typeof classifyMainFailure>,
): Extract<MainVerification, { variant: "failed" }> {
  const check = name
    .replace(/[^A-Za-z0-9._~-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 128 - "main_red_before:".length);
  return { variant: "failed", check: check || "check", cause };
}

export function selectedFailure(checks: ChecksSummary, evidence: Extract<MainEvidence, { kind: "available" }>) {
  const job = evidence.head[0];
  if (
    job &&
    checks.entries.some(
      (entry) =>
        entry.kind === "check_run" &&
        entry.conclusion === "failure" &&
        entry.checkRunId === job.checkRunId &&
        entry.name === job.name &&
        hasFailed(entry),
    )
  )
    return red(job.name, classifyMainFailure(evidence.head, evidence.base));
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
    const selectedJob = selectedFailure(checks, evidence);
    if (selectedJob) return selectedJob;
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
  gate: Pick<CodeHost, "liveFacts">,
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
    result = await host.getChecks(parsed.repo, target.revision, [], parsed.branch);
  } catch {
    return { variant: "unavailable" };
  }
  if (!result.ok || result.value.headSha !== target.revision) return { variant: "unavailable" };
  const { overall } = result.value;
  if (overall !== "green" && host.includesCommit) {
    const { repo, branch } = parsed;
    const live = await gate.liveFacts({ repo, branch, effectClass: "merge" }).catch(() => null);
    const ref = live?.ok ? live.value.ref_state : undefined;
    const head = ref?.status === "known" && ref.state === "present" && ref.sha;
    if (head && head !== target.revision && GIT_OBJECT_ID.test(head)) {
      const checks = await host.getChecks(repo, head, [], branch).catch(() => null);
      const green = checks?.ok && checks.value.headSha === head && checks.value.overall === "green";
      if (green && (await host.includesCommit(repo, branch, target.revision, head).catch(() => false))) {
        const proof = { ...target, greenRevision: head, time: new Date().toISOString() };
        return proved(target, await store.keepProof(input.revisionRef, proof));
      }
    }
  }
  if (overall === "failed") return failure(host, parsed.repo, result.value);
  if (overall !== "green") return { variant: overall };
  return proved(target, await store.keepProof(input.revisionRef, { ...target, time: new Date().toISOString() }));
}

/** A green observation of the original or of a moving branch cannot stand in for the repair. */
export async function verifyRepair(
  store: MainStore,
  host: MainHost | undefined,
  input: RepairVerificationRequest,
): Promise<RepairVerification> {
  const failed = { variant: "failed" } as const;
  const waiting = { variant: "waiting" } as const;
  const original = await store.readMain(input);
  if (
    !original ||
    original.scope.projectId !== input.projectId ||
    original.scope.itemId !== input.itemId ||
    original.scope.traversalId !== input.traversalId
  )
    return failed;
  const { target, proof } = original;
  const parsed = parseBranchTarget(target.object);
  if (!parsed || !GIT_OBJECT_ID.test(target.revision)) return failed;
  const { repairItemId } = input;
  const repair = await store.readRepair(input);
  if (typeof repair === "string") return { variant: repair };
  const repairRevision = repair.target.revision;
  if (
    repair.target.object !== target.object ||
    repair.target.system !== target.system ||
    !GIT_OBJECT_ID.test(repairRevision) ||
    repairRevision === target.revision
  )
    return failed;
  if (!validProof(repair.target, repair.proof)) return failed;
  function result(body: unknown): RepairVerification {
    return validProof(target, body) &&
      "repairItemId" in body &&
      body.repairItemId === repairItemId &&
      "repairRevision" in body &&
      body.repairRevision === repairRevision
      ? { variant: "repaired" }
      : failed;
  }
  if (proof) return result(proof.body);
  if (!host?.includesCommit || host.system !== target.system) return waiting;
  let contains: boolean | null;
  try {
    contains = await host.includesCommit(parsed.repo, parsed.branch, target.revision, repairRevision);
  } catch {
    return waiting;
  }
  if (contains !== true) return contains === false ? failed : waiting;
  return result(
    await store.keepProof(input.revisionRef, {
      ...target,
      repairRevision,
      repairItemId,
      time: new Date().toISOString(),
    }),
  );
}
