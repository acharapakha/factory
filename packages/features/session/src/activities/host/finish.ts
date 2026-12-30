import { rename } from "node:fs/promises";
import { join } from "node:path";
import {
  type Digest,
  type TurnExecution,
  type TurnExecutionResult,
  validateBugTest,
  validateBugTriage,
  validatePlanDirection,
  validateResearchBrief,
  validateResearchReport,
} from "@acharapakha/factory-contracts";
import { canonicalJson, verifyReviewAnswer } from "@acharapakha/factory-contracts/digest";
import type { SessionHostOptions } from "./bindings.ts";
import { type ChangeChecks, correctionForCheck, runChangeChecks } from "./change-checks.ts";
import type { execute } from "./execute.ts";
import { changedWorkspacePaths } from "./fresh-start.ts";
import { leanLook } from "./lean-look.ts";
import { check as findingIn } from "./live-output.ts";
import { head } from "./materialize.ts";
import { mirrorPath } from "./mirrors.ts";
import type { Prepared } from "./prepare.ts";
import { hash, Refusal, requireHost, take } from "./private.ts";
import { checkPush, findRefusedPaths, type PushInput, type RefusedPaths } from "./push.ts";
import { correctionForRefused, describeRefused } from "./refused-paths.ts";
import { scan, withhold } from "./scan.ts";
import { commandRunner } from "./workspace-tools/container.ts";

/** Until the turn is about to be sealed, the mirror is with the turn's other folders, which every end removes. */
const unsealed = (scratch: string, id: string) => join(scratch, `${id}.git`);
export const keepMirror = ({ host, scratch }: Prepared["resources"], id: string) =>
  rename(unsealed(scratch, id), mirrorPath(host.root, id));

/** Every text as it is, since JSON writes a quote or a line end differently. */
function texts(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return value && typeof value === "object" ? Object.values(value).flatMap(texts) : [];
}

/** Refuses what holds a protected value, also when JSON writes that value differently. */
async function scanned(output: Prepared["output"], value: object, refusal: string, patterns = false) {
  const bytes = Buffer.from([JSON.stringify(value), ...texts(value)].join("\n"));
  let reason: Awaited<ReturnType<typeof scan>> | "secret_detected" = await scan(output, bytes);
  if (!reason && patterns) {
    try {
      const result = await output.scanner.scan(bytes);
      if (!result.ok || !Array.isArray(result.value)) reason = "scan_failed";
      else if (result.value.length) reason = "secret_detected";
    } catch {
      reason = "scan_failed";
    }
  }
  if (!reason) return;
  await withhold(output, bytes, reason);
  throw new Refusal(refusal);
}

/** How many keys the objects of a parsed value have, at every depth. */
function keysIn(value: unknown): number {
  if (typeof value !== "object" || value === null) return 0;
  const below = Object.values(value).reduce((sum: number, each) => sum + keysIn(each), 0);
  return below + (Array.isArray(value) ? 0 : Object.keys(value).length);
}
/**
 * Of a repeated key the parser keeps only the last, so an objection could turn into an approval. In valid JSON a string
 * before a colon is always a key, so a text with more of them than the value repeats one, however it is written.
 */
function parseOnce(text: string): unknown {
  const value: unknown = JSON.parse(text);
  const written = [...text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?/g)].filter(([, colon]) => colon !== undefined);
  return written.length === keysIn(value) ? value : undefined;
}

const MAX_ANSWER_BYTES = 65_536;
function lastObject(lastMessage: string): unknown {
  try {
    if (Buffer.byteLength(lastMessage) <= MAX_ANSWER_BYTES) return parseOnce(lastMessage);
  } catch {
    // The parser's message quotes the text.
  }
  return undefined;
}

async function keepResearch(host: SessionHostOptions, { content, receipt, output, box }: Prepared, last: string) {
  const { projectId, runId } = receipt;
  requireHost(content.research, "invalid_brief");
  const { plan, ...research } = content.research;
  const candidate = {
    ...research,
    projectId,
    runId,
    sourceRevision: content.workspace?.baseRevision,
    body: lastObject(last),
  };
  const decided = plan && research.kind === "brief" ? { ...candidate, kind: "direction" as const } : undefined;
  const result = decided && validatePlanDirection(decided) ? decided : candidate;
  const bug = result.kind === "triage" || result.kind === "test";
  const invalid = bug ? "invalid_bug_result" : result.kind === "report" ? "invalid_report" : "invalid_brief";
  requireHost(
    (validateResearchBrief(result) ||
      (Boolean(decided) && validatePlanDirection(result)) ||
      validateResearchReport(result) ||
      validateBugTriage(result) ||
      validateBugTest(result)) &&
      texts(result).every((s) => s.isWellFormed() && !s.includes("\0")),
    invalid,
  );
  const text = canonicalJson(JSON.parse(JSON.stringify(result)));
  requireHost(Buffer.byteLength(text) <= MAX_ANSWER_BYTES, invalid);
  await scanned(
    output,
    result,
    bug ? "bug_result_withheld" : result.kind === "report" ? "report_withheld" : "brief_withheld",
    true,
  );
  if (result.kind === "report") {
    // Read the pinned tree itself inside the sandbox. Never follow links or read an untracked file.
    const runner = commandRunner(box);
    const read = async (args: string[]) => {
      const end = await runner.run(
        { argv: ["git", ...args], workdir: "/workspace", limitMs: 5000, keep: { head: 1048576, tail: 0 } },
        AbortSignal.timeout(6000),
      );
      requireHost(end.kind === "exited" && end.exitCode === 0 && !end.output.dropped, "invalid_report");
      return Buffer.from(end.output.head).toString();
    };
    for (const { path, line } of result.body.references) {
      requireHost(
        path.split("/").every((part) => part && part !== "." && part !== ".."),
        "invalid_report",
      );
      const entry = await read(["ls-tree", result.sourceRevision, "--", path]);
      const blob = /^100(?:644|755) blob ([a-f0-9]+)\t/.exec(entry)?.[1];
      requireHost(blob && entry.endsWith(`\t${path}\n`), "invalid_report");
      const file = await read(["cat-file", "blob", blob]);
      requireHost(file && !file.includes("\0") && line <= file.replace(/\n$/, "").split("\n").length, "invalid_report");
    }
  }
  await host.keepArtifact(Buffer.from(text));
  return hash(text);
}

const MAX_HELPER_REPORT_BYTES = 16_384;
const TRUNCATED_SUFFIX = "\n[truncated]";

function boundHelperReport(raw: string, requireText: boolean): string {
  const trimmed = raw.trim();
  requireHost(
    trimmed.isWellFormed() && !trimmed.includes("\0") && (!requireText || trimmed.length > 0),
    "invalid_report",
  );
  if (Buffer.byteLength(trimmed, "utf8") <= MAX_HELPER_REPORT_BYTES) return trimmed;
  const budget = MAX_HELPER_REPORT_BYTES - Buffer.byteLength(TRUNCATED_SUFFIX, "utf8");
  let used = 0;
  let end = 0;
  for (const ch of trimmed) {
    const size = Buffer.byteLength(ch, "utf8");
    if (used + size > budget) break;
    used += size;
    end += ch.length;
  }
  return `${trimmed.slice(0, end)}${TRUNCATED_SUFFIX}`;
}

async function scanHelperReport({ output }: Prepared, lastMessage: string, requireText: boolean) {
  const report = boundHelperReport(lastMessage, requireText);
  await scanned(output, { report }, "report_withheld", true);
  return report;
}

async function keepAnswer(host: SessionHostOptions, { content, output }: Prepared, lastMessage: string) {
  const value = lastObject(lastMessage);
  const answer = verifyReviewAnswer(content, value);
  if (!answer) {
    host.report("review_unanswered");
    return undefined;
  }
  await scanned(output, answer, "answer_withheld");
  const text = canonicalJson(JSON.parse(JSON.stringify(answer)));
  await host.keepArtifact(Buffer.from(text));
  return hash(text);
}

/** What the check before a push gets for this commit. Its copy of the commits goes to `copy`. */
async function pushInput(
  host: SessionHostOptions,
  { content, folders }: Prepared,
  request: TurnExecution,
  revision: string,
  copy: string,
): Promise<PushInput> {
  requireHost(content.workspace && folders.workspace, "workspace_missing");
  const { repository, baseRevision } = content.workspace;
  return {
    ...(await host.policy(request, revision)),
    repository,
    baseRevision,
    headRevision: revision,
    sourceBranch: "work",
    runPath: folders.workspace,
    mirrorPath: copy,
  };
}

async function freeze(
  host: SessionHostOptions,
  p: Prepared,
  request: TurnExecution,
  id: string,
  revision: string,
  scope: PushInput["scope"] | undefined,
  checks: ChangeChecks | undefined,
  clean: (text: string) => Promise<boolean>,
  signal: AbortSignal,
) {
  const { resources } = p;
  requireHost(resources.plan.workspace === "isolated_clone", "workspace_missing");
  let summaryDigest: Digest | undefined;
  let refused: RefusedPaths | undefined;
  const checked = await checkPush(
    {
      ...p.output,
      stage: async (checked, diff) => {
        const summary = { ...checked, ...(checks && { checks }) };
        summaryDigest = hash(canonicalJson(JSON.parse(JSON.stringify(summary))));
        await host.stage(id, summary, diff, mirrorPath(host.root, id), summaryDigest);
      },
      refused: (paths) => {
        refused = paths;
      },
    },
    {
      ...(await pushInput(host, p, request, revision, unsealed(resources.scratch, id))),
      ...(scope && { scope }),
    },
    (code) => host.report(code),
    signal,
  );
  if (!checked.ok) {
    if (refused)
      host.report(checked.error.kind, `Run ${request.fence.runId}. ${await describeRefused(refused, clean)}`);
    throw new Refusal(checked.error.kind);
  }
  requireHost(summaryDigest, "summary_missing");
  return summaryDigest;
}

type Events = Awaited<ReturnType<typeof execute>>;

/** Where the turn stands after the agent's program has ended. */
async function standing(
  host: SessionHostOptions,
  { resources, content, box }: Prepared,
  request: TurnExecution,
  end: Events["end"],
  signal: AbortSignal,
) {
  requireHost(!resources.errors.length, "turn_cleanup_failed");
  const facts = end.type === "turn.completed" ? await host.facts(request) : undefined;
  const turnOutcome =
    facts?.waiting || (end.type === "turn.completed" && end.stopReason === "waiting")
      ? "waiting_for"
      : end.type === "turn.completed" && end.stopReason === "end"
        ? "result"
        : "continue";
  const final = turnOutcome === "result";
  const isHelper = content.delegation?.variant === "helper";
  const delegating = final && !isHelper && (facts?.stagedRequests.length ?? 0) > 0;
  let wipCommit: string | undefined;
  let adoptedHead: string | undefined;
  let helperStartHead: string | undefined;
  // A question comes before the work. The writer starts again with the answer, so a commit made too early is dropped.
  if (content.workspace && turnOutcome !== "waiting_for") {
    const { baseRevision: base, start, continueFrom } = content.workspace;
    const revision = await head(box, base);
    if (isHelper) {
      helperStartHead =
        content.delegation?.variant === "helper"
          ? (content.delegation.startHead ?? (continueFrom ?? start)?.headRevision ?? base)
          : undefined;
      if (revision !== helperStartHead) {
        requireHost(resources.plan.workspace === "isolated_clone", "validator_changed");
        wipCommit = revision;
      }
    } else if (delegating) {
      const startHead = (continueFrom ?? start)?.headRevision ?? base;
      if (revision !== base && revision !== startHead) {
        requireHost(resources.plan.workspace === "isolated_clone", "validator_changed");
        wipCommit = revision;
      }
    } else if (revision !== base && revision !== start?.headRevision) {
      // What an earlier pass committed is not the work of this one; an in-pass continueFrom may be adopted unchanged.
      requireHost(resources.plan.workspace === "isolated_clone", "validator_changed");
      wipCommit = revision;
    } else if (final && resources.plan.workspace === "isolated_clone") {
      if (start?.adoptable && revision === start.headRevision && !(await changedWorkspacePaths(box, signal)).length)
        adoptedHead = revision;
      else host.report("no_commit");
    }
  }
  return { end, facts, turnOutcome, final, isHelper, delegating, wipCommit, adoptedHead, helperStartHead } as const;
}

export async function finish(
  host: SessionHostOptions,
  p: Prepared,
  request: TurnExecution,
  journalId: string,
  first: Events,
  objective: string,
  /** Ends the checks and the corrections early enough to seal the last commit. */
  extra: AbortSignal,
  /** Gives the turn to the writer once more, with this added to its objective. Nothing comes back if that failed. */
  again: (note: string) => Promise<Events | undefined>,
  /** Ends the turn. */
  signal: AbortSignal,
) {
  const { resources, content, box, output } = p;
  const { logicalTurn, fence } = request;
  let { quota, lastMessage } = first;
  let now = await standing(host, p, request, first.end, signal);
  // The agent's program and its calls have ended, so nothing changes the workspace meanwhile.
  const cleanUntil = (until: AbortSignal) => async (text: string | Uint8Array) =>
    !(await findingIn(output, text, until).catch(() => "unavailable"));
  const clean = cleanUntil(extra);
  /** Decides nothing: the check before the seal still follows, also after a look that failed or took too long. */
  const look = async ({ final, wipCommit }: typeof now) => {
    if (!final || !wipCommit) return undefined;
    if (extra.aborted) return "unknown";
    const late = Promise.withResolvers<"unknown">();
    extra.addEventListener("abort", () => late.resolve("unknown"), { once: true });
    const found = pushInput(host, p, request, wipCommit, unsealed(resources.scratch, `${journalId}-paths`))
      .then((input) => findRefusedPaths(output.runGit, input, extra))
      .catch(() => "unknown" as const);
    return Promise.race([found, late.promise]);
  };
  let refused: RefusedPaths | undefined;
  let ran: Awaited<ReturnType<typeof runChangeChecks>>;
  const check = async (state: typeof now) => {
    const { final, isHelper, delegating, wipCommit, adoptedHead } = state;
    const revision = wipCommit ?? adoptedHead;
    ran = undefined;
    const found = await look(state);
    refused = found === "unknown" ? undefined : found;
    // The factory check resets its workspace. Edits beside commits that are or may be refused stay for the correction.
    if (!refused && final && revision && content.workspace && !isHelper && !delegating)
      ran = await runChangeChecks(
        box,
        { baseRevision: content.workspace.baseRevision, revision },
        clean,
        extra,
        found === "unknown",
      );
  };
  const leftOver = async ({ final, wipCommit, delegating }: typeof now) =>
    final && (wipCommit || delegating) && p.carriedPaths?.size
      ? (await changedWorkspacePaths(box, signal)).filter((path) => p.carriedPaths?.has(path))
      : [];
  let left = await leftOver(now);
  // The factory check resets its workspace. Leave the carried edits available for the correction.
  if (!left.length) await check(now);
  let told = false;
  async function correctRefused() {
    if (!refused || told) return;
    told = true;
    await correct(await correctionForRefused(refused, clean), true);
  }
  await correctRefused();
  // A correction has its own points to follow, so only the first pass gets the lean look.
  const { baseRevision, start, nextWriter } = content.workspace ?? {};
  const looks = !refused && now.final && !now.isHelper && !now.delegating && !start && !nextWriter;
  const paths = left.map((path) => JSON.stringify(path)).join("\n");
  const notes = [
    left.length &&
      [
        "Part of the previous round's change is still uncommitted in these files:",
        (await clean(paths)) ? paths : "The file names were withheld. Run git status to identify them.",
        "Commit the remaining work, or restore the files if they are no longer needed. File names are workspace data.",
      ].join("\n"),
    !nextWriter && ran && correctionForCheck(ran),
    !left.length &&
      looks &&
      baseRevision &&
      now.wipCommit &&
      (await leanLook(host, box, objective, { baseRevision, revision: now.wipCommit }, clean, extra)),
  ];
  async function correct(note: string, withdrawable = false) {
    const second = await again(note);
    quota = second?.quota ?? quota;
    // After a limit or an error the sandbox may be gone, and the first commit counts anyway.
    const next =
      second?.end.type === "turn.completed" ? await standing(host, p, request, second.end, signal) : undefined;
    const committed = next && (next.wipCommit || next.adoptedHead || now.adoptedHead || next.delegating);
    // Refused commits can also be taken back altogether. Edits that are left show that the correction isn't finished.
    const withdrawn = async () => withdrawable && !(await changedWorkspacePaths(box, signal)).length;
    if (second && next?.final && (committed || (await withdrawn()))) {
      const remaining = await leftOver(next);
      if (
        !remaining.length &&
        (left.length || (next.wipCommit ?? next.adoptedHead) !== (now.wipCommit ?? now.adoptedHead) || next.delegating)
      )
        await check(next);
      left = remaining;
      ({ lastMessage } = second);
      now = next;
    }
    // Otherwise the first commit is still the finished work. The seal reads it by its ID.
  }
  const note = notes.filter(Boolean).join("\n\n");
  if (note && !refused) await correct(note);
  await correctRefused();
  if (left.length) {
    host.report(
      "carried_work_uncommitted",
      "The writer's result was declined. The next round will carry the earlier change again",
    );
    // Let stage assessment take its existing no-summary route, so the round keeps its last finished change.
    now = { ...now, wipCommit: undefined };
  }
  const { end, facts, turnOutcome, final, isHelper, delegating, wipCommit, adoptedHead, helperStartHead } = now;
  let summaryDigest: Digest | undefined;
  let answerDigest: Digest | undefined;
  let resultDigest: Digest | undefined;
  let reportDigest: Digest | undefined;
  let helperReport: string | undefined;
  if (final) {
    await resources.closeTools();
    requireHost(!resources.errors.length, "tools_close_failed");
    if (content.research) resultDigest = await keepResearch(host, p, lastMessage);
    const stopped = take(await host.containers.stop(box.containerId, box.scope, { timeoutMs: 0 }), "stop_failed");
    requireHost(stopped.exitCode !== null, "stop_unconfirmed");
    if (isHelper) helperReport = await scanHelperReport(p, lastMessage, !wipCommit);
    if (wipCommit)
      summaryDigest = await freeze(
        host,
        p,
        request,
        journalId,
        wipCommit,
        isHelper && helperStartHead && content.delegation?.variant === "helper"
          ? { startHead: helperStartHead, allowedPaths: content.delegation.allowedPaths }
          : undefined,
        ran?.checks,
        cleanUntil(signal),
        signal,
      );
    if (content.review) answerDigest = await keepAnswer(host, p, lastMessage);
  }
  const common = { logicalTurn, fence, ...(wipCommit && { wipCommit }), ...(quota && { quotaObservation: quota }) };
  let result: TurnExecutionResult;
  if (end.type === "turn.limit") {
    result = {
      ...common,
      variant: "limit_hit",
      kind: end.kind,
      ...(end.resetsAt !== null && { resetsAt: end.resetsAt }),
    };
  } else {
    requireHost(facts, "facts_missing");
    const failureObservations = [...facts.failureObservations];
    if (final && start?.adoptable && !wipCommit && !isHelper && !delegating) {
      const end = ran?.checks[0].end;
      if (!adoptedHead || (end?.variant === "exited" && end.exitCode !== 0)) {
        failureObservations.push({
          logicalTurn,
          checkId: adoptedHead ? "change_checks" : "workspace",
          failureClass: adoptedHead ? "change_checks_failed" : "no_commit",
          targetId: start.headRevision,
          resultRef: journalId,
        });
      }
    }
    result = {
      ...common,
      variant: "completed",
      journalRef: journalId,
      journalDigest: hash(""),
      consumedDeliveryIds: request.deliveryIds,
      stagedRequests: left.length ? [] : facts.stagedRequests,
      failureObservations,
      stopReason: end.stopReason,
      turnOutcome,
      usageRef: journalId,
    };
  }
  await scanned(output, result, "result_withheld");
  if (helperReport !== undefined) {
    await host.keepArtifact(Buffer.from(helperReport, "utf8"));
    reportDigest = hash(helperReport);
  }
  return { result, sealed: { summaryDigest, answerDigest, resultDigest, reportDigest }, final };
}
