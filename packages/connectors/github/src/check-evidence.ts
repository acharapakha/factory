import { stripVTControlCharacters } from "node:util";
import { scanExact } from "@acharapakha/factory-platform/scan";
import {
  type CheckEntry,
  type CheckEvidence,
  type CheckEvidenceReader,
  type CheckExecution,
  type ChecksSummary,
  GIT_OBJECT_ID,
  hasFailed,
  isFailedConclusion,
} from "@acharapakha/factory-ports/code-host";
import { isCheckConclusion, isPositiveInt, matchesUrl, type ReadSession } from "./facts.ts";
import { readCheckpoint, record, type stepLog } from "./http.ts";
import type { Writer } from "./write.ts";

type ProtectedValues = readonly (string | { readonly email: string })[];

/** Its presence turns the reader on. */
export interface CheckLogs {
  /** Strings match exactly. Mark addresses for case-insensitive matching. */
  protectedValues(): ProtectedValues | Promise<ProtectedValues>;
  clean(bytes: Uint8Array, signal: AbortSignal): Promise<boolean>;
}

export type EvidenceRequest = Parameters<CheckEvidenceReader["readCheckEvidence"]>[0] & {
  /** For a merged commit, prefer a repeated failure of a job that passed on the base. */
  readonly preferNewFailure?: boolean;
};
type Row = Record<string, unknown> & { id: number };
type Observation = CheckExecution & { readonly name: string; readonly conclusion: string };
export type ObserveAttempts = (head: readonly Observation[], base: readonly Observation[]) => void;
export type GitHubEvidence = CheckEvidence & { readonly publicVisibility?: true; readonly checkRunId?: number };
export type Reading = GitHubEvidence & { readonly attempts?: Parameters<ObserveAttempts> };

async function list(session: ReadSession, path: string, field: "workflow_runs" | "jobs", sha: string) {
  const pages = await session.getPages(`${session.repoUrl}/actions/${path}per_page=100`);
  if (!pages.ok) return;
  let total: number | undefined;
  const rows = new Map<number, Row>();
  for (const page of pages.value) {
    if (!record(page) || (!isPositiveInt(page.total_count) && page.total_count !== 0) || !Array.isArray(page[field]))
      return;
    total ??= page.total_count;
    if (total !== page.total_count) return;
    for (const row of page[field]) {
      if (
        !record(row) ||
        !isPositiveInt(row.id) ||
        rows.has(row.id) ||
        row.head_sha !== sha ||
        !matchesUrl(row.url, session.repoUrl, `/actions/${field === "jobs" ? "jobs" : "runs"}/${row.id}`)
      )
        return;
      rows.set(row.id, { ...row, id: row.id });
    }
  }
  if (total === rows.size) return [...rows.values()];
}

async function runs(session: ReadSession, sha: string) {
  const rows = await list(session, `runs?head_sha=${sha}&`, "workflow_runs", sha);
  if (
    rows?.every(
      (r) =>
        isPositiveInt(r.workflow_id) &&
        isPositiveInt(r.check_suite_id) &&
        isPositiveInt(r.run_attempt) &&
        record(r.repository) &&
        matchesUrl(r.repository.url, session.repoUrl, "") &&
        (r.head_repository === undefined ||
          (record(r.head_repository) && matchesUrl(r.head_repository.url, session.repoUrl, ""))),
    )
  )
    return rows;
}

// A queued rerun can still be numbered 1. Its checks can show the old failure even after the rerun passed.
const waitingForChecks = (run: Row) =>
  run.status === "completed"
    ? run.conclusion === "success"
    : ["queued", "in_progress", "requested", "waiting", "pending"].includes(String(run.status));

/** Match the whole failure before asking for any jobs, once per workflow run. */
export async function rerunJobs(
  session: ReadSession,
  { headSha, overall, entries, failedSuites = [] }: ChecksSummary,
  observeOnly: boolean | "reconcile",
  branch: string,
  prNumber: number,
  send: (id: number) => ReturnType<Writer>,
): Promise<"running" | "not"> {
  if (overall !== "failed" || !GIT_OBJECT_ID.test(headSha)) return "not";
  const suites = new Set(failedSuites.map(({ id }) => id));
  for (const entry of entries.filter(hasFailed)) {
    if (entry.kind !== "check_run" || !isPositiveInt(entry.suiteId)) return "not";
    suites.add(entry.suiteId);
  }
  if (!suites.size) return "not";
  const head = await runs(session, headSha);
  if (!head) return "not";
  const matches = (run: Row) => {
    const pr = Array.isArray(run.pull_requests) && unique(run.pull_requests);
    return run.event === "pull_request" && run.head_branch === branch && record(pr) && pr.number === prNumber;
  };
  const start: number[] = [];
  for (const suite of suites) {
    const run = unique(head.filter((r) => r.check_suite_id === suite));
    if (!run || !matches(run)) return "not";
    if (waitingForChecks(run)) continue;
    if (
      observeOnly === "reconcile" ||
      run.status !== "completed" ||
      run.run_attempt !== 1 ||
      !isCheckConclusion(run.conclusion) ||
      !isFailedConclusion(run.conclusion)
    )
      return "not";
    if (!observeOnly) start.push(run.id);
  }
  for (const id of start) {
    const result = await send(id);
    if (result.ok) {
      if (result.value.status !== 201) return "not";
      continue;
    }
    if (result.error.kind !== "unavailable" || !result.error.retryable) return "not";
    // A lost response may hide a queued rerun still numbered 1. Never repeat the write to find out.
    const run = (await runs(session, headSha))?.find((r) => r.id === id);
    if (!run || !matches(run) || !waitingForChecks(run)) return "not";
  }
  return "running";
}

/**
 * Two events for one commit start two runs, and the workflow's concurrency rule cancels the older one. Its results say
 * nothing about the commit once a newer run of the same workflow, event and branch ends with success or failure.
 */
const superseded = (run: Row, rows: readonly Row[]) =>
  run.status === "completed" &&
  run.conclusion === "cancelled" &&
  isPositiveInt(run.run_number) &&
  typeof run.event === "string" &&
  typeof run.head_branch === "string" &&
  rows.some(
    (r) =>
      r.workflow_id === run.workflow_id &&
      r.event === run.event &&
      r.head_branch === run.head_branch &&
      isPositiveInt(r.run_number) &&
      r.run_number > Number(run.run_number) &&
      ordinaryRun(r),
  );

const ordinaryRun = (run: Row) =>
  run.status === "completed" && (run.conclusion === "success" || run.conclusion === "failure");

const settledRun = (run: Row) =>
  ordinaryRun(run) || (run.status === "completed" && (run.conclusion === "skipped" || run.conclusion === "neutral"));

function unique<T>(rows: readonly T[] | undefined) {
  if (rows?.length === 1) return rows[0];
}

/** A partial rerun can omit this job. Only a complete, verified search can establish absence (null). */
async function execution(
  session: ReadSession,
  cache: Map<string, Row[]>,
  run: Row | undefined,
  entry: CheckEntry,
  sha: string,
  before?: number,
) {
  if (run?.status !== "completed" || !isPositiveInt(entry.appId)) return;
  const { workflow_id: workflowId, id: runId, run_attempt: latestAttempt, check_suite_id: suiteId } = run;
  if (!isPositiveInt(workflowId) || !isPositiveInt(latestAttempt) || !isPositiveInt(suiteId)) return;
  let job: Row | undefined;
  let attempt = before === undefined ? latestAttempt : before - 1;
  for (; attempt >= 1; attempt--) {
    const pathToJobs = `runs/${runId}/attempts/${attempt}/jobs?`;
    const jobs = cache.get(pathToJobs) ?? (await list(session, pathToJobs, "jobs", sha));
    if (
      !jobs ||
      jobs.some(
        (j) =>
          j.run_id !== runId ||
          j.run_attempt !== attempt ||
          !matchesUrl(j.run_url, session.repoUrl, `/actions/runs/${runId}`) ||
          typeof j.name !== "string",
      )
    )
      return;
    cache.set(pathToJobs, jobs);
    const matches = jobs.filter((j) => j.name === entry.name);
    if (matches.length > 1) return;
    job = matches[0];
    if (job) break;
  }
  if (!job) return null;
  if (
    job.status !== "completed" ||
    !isCheckConclusion(job.conclusion) ||
    job.conclusion === "pending" ||
    typeof job.check_run_url !== "string"
  )
    return;
  const checkRunId = Number(job.check_run_url.split("/").at(-1));
  const path = `/check-runs/${checkRunId}`;
  if (!isPositiveInt(checkRunId) || !matchesUrl(job.check_run_url, session.repoUrl, path)) return;
  const result = await session.get(session.repoUrl + path);
  if (!result.ok) return;
  const check = result.value.body;
  if (
    !record(check) ||
    !matchesUrl(check.url, session.repoUrl, path) ||
    check.id !== checkRunId ||
    check.name !== entry.name ||
    check.head_sha !== sha ||
    check.status !== "completed" ||
    !record(check.check_suite) ||
    check.check_suite.id !== suiteId ||
    !record(check.app) ||
    check.app.id !== entry.appId ||
    check.app.slug !== "github-actions" ||
    check.conclusion !== job.conclusion
  )
    return;
  const identity: CheckExecution = {
    workflowId,
    runId,
    attempt,
    suiteId,
    jobId: job.id,
    checkRunId,
    appId: entry.appId,
  };
  return { identity, job, conclusion: job.conclusion };
}

function failedStep(job: Row) {
  if (!Array.isArray(job.steps)) return;
  const numbers = new Set<number>();
  const failed: { number: number; name: string }[] = [];
  for (const step of job.steps) {
    if (!record(step) || !isPositiveInt(step.number) || numbers.has(step.number) || typeof step.name !== "string")
      return;
    numbers.add(step.number);
    if (
      step.status === "completed" &&
      step.conclusion === "failure" &&
      step.name.trim() &&
      !/^(?:Set up job|Complete job|Post |Run actions\/checkout)/i.test(step.name)
    )
      failed.push({ number: step.number, name: step.name });
  }
  return failed.find((step) => /\b(?:tests?|build|typecheck)\b/i.test(step.name)) ?? failed[0];
}

function cleanText(text: string) {
  return stripVTControlCharacters(text.replaceAll("\r\n", "\n")).replace(/(?!\n)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "");
}

const limit = 16 * 1024;

/** Quote names and text together. Count the JSON escapes too. */
function quote(job: string, step: string, names: string[], text: string) {
  const others = names.slice(0, 10);
  const omitted = names.length - others.length;
  if ([job, step, ...others].some((name) => !name.isWellFormed() || cleanText(name) !== name || name.includes("\n")))
    return;
  const header = { job, step, others, ...(omitted && { omitted }) };
  let room = limit - Buffer.byteLength(JSON.stringify({ ...header, log: "" }));
  // Actions starts a shell step with a group containing the command, shell and environment.
  const setup = /^(?:[0-9T:.Z-]+ )?##\[group\]Run /.test(text) ? text.indexOf("##[endgroup]") : -1;
  const startOfOutput = setup < 0 ? 0 : setup + "##[endgroup]".length;
  const failure = text.lastIndexOf("##[error]");
  const end = failure < 0 ? -1 : text.indexOf("\n", failure);
  const lines = text
    .slice(startOfOutput, end < 0 ? undefined : end)
    .replace(/^\n/, "")
    .trimEnd()
    .slice(-limit)
    .split("\n")
    .slice(-200);
  const tail = Array.from(lines.join("\n"));
  let start = tail.length;
  while (start > 0) {
    const char = tail[start - 1];
    if (!char?.isWellFormed()) break;
    room -= Buffer.byteLength(JSON.stringify(char)) - 2;
    if (room < 0) break;
    start--;
  }
  const log = tail.slice(start).join("");
  if (log.trim()) return JSON.stringify({ ...header, log });
}

export async function readEvidence(
  session: ReadSession,
  { headSha, baseSha, checks, preferNewFailure }: EvidenceRequest,
  logs: CheckLogs,
  download: (jobId: number, step: number) => ReturnType<typeof stepLog>,
  includeAttempts: boolean,
  signal: AbortSignal,
): Promise<Reading> {
  const unknown = { kind: "unavailable", reason: "identity_unknown" } as const;
  if (
    !GIT_OBJECT_ID.test(headSha) ||
    !GIT_OBJECT_ID.test(baseSha) ||
    headSha === baseSha ||
    checks.headSha !== headSha ||
    checks.overall !== "failed"
  )
    return unknown;
  const head = await runs(session, headSha);
  if (!head) return unknown;
  if (new Set(head.map((r) => r.check_suite_id)).size !== head.length) return unknown;
  const replaced = new Set(head.filter((r) => superseded(r, head)).map((r) => r.check_suite_id));
  if (head.some((r) => !replaced.has(r.check_suite_id) && !settledRun(r))) return unknown;
  const failures = checks.entries.filter((e) => hasFailed(e) && !(e.kind === "check_run" && replaced.has(e.suiteId)));
  if (
    !failures.length ||
    failures.some(
      (e) =>
        e.kind !== "check_run" ||
        e.conclusion !== "failure" ||
        !isPositiveInt(e.suiteId) ||
        !isPositiveInt(e.checkRunId) ||
        !isPositiveInt(e.appId),
    )
  )
    return unknown;
  const failedSuiteIds = new Set<unknown>(failures.map((entry) => entry.suiteId));
  if (checks.failedSuites?.some(({ id }) => !replaced.has(id) && !failedSuiteIds.has(id))) return unknown;
  if (head.some((r) => r.conclusion === "failure" && !failedSuiteIds.has(r.check_suite_id))) return unknown;
  const verified: { entry: CheckEntry; run: Row; failed: CheckExecution; job: Row }[] = [];
  const identities = new Set<string>();
  const checkIds = new Set<number>();
  const cache = new Map<string, Row[]>();
  for (const entry of failures) {
    const run = unique(head.filter((r) => r.check_suite_id === entry.suiteId));
    if (!run) return unknown;
    const failed = await execution(session, cache, run, entry, headSha);
    if (!failed || failed.identity.checkRunId !== entry.checkRunId || failed.conclusion !== "failure") return unknown;
    const identity = JSON.stringify([failed.identity.workflowId, entry.name]);
    if (identities.has(identity) || checkIds.has(failed.identity.checkRunId)) return unknown;
    identities.add(identity);
    checkIds.add(failed.identity.checkRunId);
    verified.push({ entry, run, failed: failed.identity, job: failed.job });
  }
  verified.sort(
    (a, b) =>
      a.failed.workflowId - b.failed.workflowId ||
      (a.entry.name < b.entry.name ? -1 : a.entry.name > b.entry.name ? 1 : a.failed.checkRunId - b.failed.checkRunId),
  );
  const candidates = verified.filter(({ entry }) => !/(?:^|\/\s*)(?:ci-ok|summary|aggregate)$/i.test(entry.name));
  const usable = candidates.slice(0, 5).flatMap((candidate) => {
    const step = failedStep(candidate.job);
    return step ? [{ ...candidate, step }] : [];
  });
  const first = usable[0];
  if (!first)
    return { kind: "unavailable", reason: preferNewFailure && candidates.length ? "base_unknown" : "no_failed_step" };
  type Candidate = (typeof usable)[number];
  async function attemptsFor({ entry, failed, run }: Candidate, passed?: CheckExecution) {
    const observations: Observation[] = [{ ...failed, name: entry.name, conclusion: "failure" }];
    if (!includeAttempts && !preferNewFailure) return observations;
    const jobIds = new Set(verified.map(({ failed }) => failed.jobId));
    const seenChecks = new Set(checkIds);
    if (passed) {
      jobIds.add(passed.jobId);
      seenChecks.add(passed.checkRunId);
    }
    let before = failed.attempt;
    while (before > 1) {
      const earlier = await execution(session, cache, run, entry, headSha, before);
      if (earlier === null) break;
      if (!earlier || jobIds.has(earlier.identity.jobId) || seenChecks.has(earlier.identity.checkRunId)) return;
      jobIds.add(earlier.identity.jobId);
      seenChecks.add(earlier.identity.checkRunId);
      observations.push({ ...earlier.identity, name: entry.name, conclusion: earlier.conclusion });
      if (preferNewFailure && earlier.conclusion !== "failure") break;
      before = earlier.identity.attempt;
    }
    return observations;
  }

  const base = await runs(session, baseSha);
  let failedBefore = 0;
  let selected: (Candidate & { passed?: CheckExecution; observations: Observation[] | undefined }) | undefined;
  for (const candidate of preferNewFailure ? usable : [first]) {
    const { entry, failed } = candidate;
    if (selected && failed.attempt === 1) continue;
    const ran = base?.filter((r) => r.workflow_id === failed.workflowId && !superseded(r, base));
    // The merge queue tests a commit before the push to the branch starts its own run, which may skip jobs.
    // A failure on the branch itself has to look at both, so it stays unknown.
    const queued = preferNewFailure ? [] : ran?.filter((r) => r.event === "merge_group");
    const run = unique(queued?.length ? queued : ran);
    if (!run || head.some((r) => r.id === run.id)) continue;
    const previous = await execution(session, cache, run, entry, baseSha);
    // The base was judged without this job, so it wasn't red there. Only the change's writer can look.
    if (!preferNewFailure && (previous === null || previous?.conclusion === "skipped")) {
      selected = { ...candidate, observations: await attemptsFor(candidate) };
      break;
    }
    if (
      !previous ||
      previous.identity.jobId === failed.jobId ||
      previous.identity.checkRunId === failed.checkRunId ||
      previous.identity.suiteId === failed.suiteId
    )
      continue;
    if (previous.conclusion === "failure") failedBefore++;
    if (previous.conclusion !== "success") continue;
    const observations = await attemptsFor(candidate, previous.identity);
    const choice = { ...candidate, passed: previous.identity, observations };
    // Keep the first new failure even if its history is unreadable, unless a later job proves a repeat.
    selected ??= choice;
    if (observations && observations.length > 1 && observations.every((job) => job.conclusion === "failure")) {
      selected = choice;
      break;
    }
  }
  if (!selected) {
    // Missing steps and candidates beyond the limit also leave the comparison incomplete.
    if (failedBefore !== (preferNewFailure ? candidates.length : 1))
      return { kind: "unavailable", reason: "base_unknown" };
    return {
      kind: "unavailable",
      reason: "base_failed",
      ...(includeAttempts && { checkRunId: first.failed.checkRunId }),
    };
  }
  const { entry, failed, step, passed, observations } = selected;
  if (!observations) return unknown;
  const log = await download(failed.jobId, step.number);
  if (!log?.raw.length) return { kind: "unavailable", reason: "log_unavailable" };
  const { raw, withheld } = log;
  const text = cleanText(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  const others = failures
    .filter((e) => e !== entry)
    .map((e) => e.name)
    .sort();
  const extract = quote(entry.name, step.name, others, text);
  const blocked = { kind: "unavailable", reason: "log_withheld" } as const;
  if (!extract) return blocked;
  try {
    readCheckpoint();
    const values = [
      ...withheld,
      ...(await logs.protectedValues()).map((value) =>
        typeof value === "string" ? value : { asciiCaseInsensitive: value.email },
      ),
    ];
    const cleaned = Buffer.from(text);
    const names = Buffer.from([entry.name, step.name, ...others].join("\n"));
    for (const bytes of [raw, ...(raw.equals(cleaned) ? [] : [cleaned]), names, Buffer.from(extract)]) {
      readCheckpoint();
      const exact = scanExact(bytes, values);
      if (!exact.ok || exact.value.length) return blocked;
      readCheckpoint();
      if ((await logs.clean(bytes, signal)) !== true) return blocked;
    }
  } catch {
    return blocked;
  }
  return {
    kind: "available",
    failed,
    ...(passed && { passed }),
    stepNumber: step.number,
    extract,
    attempts: [observations, passed ? [{ ...passed, name: entry.name, conclusion: "success" }] : []],
  };
}
