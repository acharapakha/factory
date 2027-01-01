import { rename } from "node:fs/promises";
import { join } from "node:path";
import {
  type Digest,
  type Handoff,
  type TurnExecution,
  type TurnExecutionResult,
  validateBugTest,
  validateBugTriage,
  validatePlanDirection,
  validateResearchBrief,
  validateResearchReport,
} from "@acharapakha/factory-contracts";
import { canonicalJson, verifyReviewAnswer } from "@acharapakha/factory-contracts/digest";
import { isFailedCheck, progressLine } from "@acharapakha/factory-contracts/words";
import { readHandoff } from "../../handoff.ts";
import type { SessionHostOptions } from "./bindings.ts";
import { type ChangeChecks, runChangeChecks } from "./change-checks.ts";
import type { execute } from "./execute.ts";
import { changedWorkspacePaths, workspaceChanges } from "./fresh-start.ts";
import { leanLook } from "./lean-look.ts";
import { check as findingIn } from "./live-output.ts";
import { head } from "./materialize.ts";
import { mirrorPath } from "./mirrors.ts";
import type { Prepared } from "./prepare.ts";
import { hash, Refusal, requireHost, take } from "./private.ts";
import { checkPush, findRefusedPaths, type PushInput, type RefusedPaths } from "./push.ts";
import { correctionForRefused, describeRefused } from "./refused-paths.ts";
import { scan, withhold } from "./scan.ts";
import { commandRunner, keepAll } from "./workspace-tools/container.ts";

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
        { argv: ["git", ...args], limitMs: 5000, keep: { head: 1048576, tail: 0 } },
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

/**
 * The answer that a reviewer ended with. Only its last message counts, and that has to be the answer and nothing else.
 * A blank last message is no answer, and no earlier message takes its place.
 * Nothing is cut out of it: a progress line before, after or inside the object makes it unreadable. The blocks of the
 * message are joined, and JSON could hide such a line in a text, so each block is looked at for one at its start.
 */
function lastAnswer({ content }: Prepared, said: Events["said"]) {
  const last = said.at(-1);
  if (!last) return undefined;
  const blocks = last.message === undefined ? [last] : said.filter(({ message }) => message === last.message);
  const whole = blocks.map(({ text }) => text).join("");
  let at = 0;
  for (const { text } of blocks) {
    // The line can go on in the next block, so it is looked for in the joined text.
    const line = /^\s*(Progress: .*?\| \d+ min)/.exec(whole.slice(at))?.[1];
    if (line && progressLine(line)) return undefined;
    at += text.length;
  }
  return verifyReviewAnswer(content, lastObject(whole));
}

const REVIEW_AGAIN =
  "The factory could not read the answer of your review. Review the same commit once more. You can use what you already checked. End with a message that holds exactly one JSON object in the required form and nothing else. Write no progress line after your last tool call.";

async function keepAnswer(host: SessionHostOptions, { output }: Prepared, answer: ReturnType<typeof lastAnswer>) {
  if (!answer) {
    host.report("review_unanswered");
    return undefined;
  }
  await scanned(output, answer, "answer_withheld");
  const text = canonicalJson(JSON.parse(JSON.stringify(answer)));
  await host.keepArtifact(Buffer.from(text));
  return hash(text);
}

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
  signal: AbortSignal,
) {
  const { resources } = p;
  requireHost(resources.plan.workspace === "isolated_clone", "workspace_missing");
  let summaryDigest: Digest | undefined;
  let rule: string | undefined;
  let path: string | undefined;
  let scanFailure: { changeProblem: boolean; cause: string; path?: string } | undefined;
  const input = await pushInput(host, p, request, revision, unsealed(resources.scratch, id));
  const checked = await checkPush(
    {
      ...p.output,
      finding(id, file) {
        rule = id;
        path = file;
      },
      scanFailure(changeProblem, cause, file) {
        scanFailure = { changeProblem, cause, ...(file && { path: file }) };
      },
      stage: async (checked, diff) => {
        const text = (value: object) => canonicalJson(JSON.parse(JSON.stringify(value)));
        let summary = { ...checked, ...(checks && { checks }) };
        // The check output is scanned on its own before. Here it is scanned exactly as it is stored.
        if (
          checks?.some(({ output }) => output !== undefined) &&
          (await findingIn(p.output, text(summary), signal).catch(() => "unavailable"))
        )
          summary = { ...checked, checks: checks.map(({ output: _, ...check }) => check) };
        summaryDigest = hash(text(summary));
        await host.stage(id, summary, diff, mirrorPath(host.root, id), summaryDigest);
      },
    },
    { ...input, ...(scope && { scope }) },
    (code) => host.report(code),
    signal,
  );
  if (!checked.ok) {
    if (checked.error.kind === "protected_path") {
      const refused = await findRefusedPaths(
        p.output.runGit,
        { ...input, mirrorPath: unsealed(resources.scratch, `${id}-paths`) },
        signal,
      ).catch(() => undefined);
      const clean = async (text: string) => !(await findingIn(p.output, text, signal).catch(() => "unavailable"));
      const described = refused ? await describeRefused(refused, clean) : "The files could not be listed.";
      host.report("protected_path", `Run ${request.fence.runId}. ${described}`);
      // For the next attempt of the run. This one may have had no time left for a correction.
      throw new Refusal("protected_path", { cause: correctionForRefused(refused, described, true) });
    }
    if (scanFailure) {
      const { changeProblem, cause, path } = scanFailure;
      if (!changeProblem) throw new Refusal("scan_unavailable", { cause });
      const named = path && /^[A-Za-z0-9._/-]+$/.test(path) ? `${cause}:${path.replaceAll("/", "~")}` : undefined;
      const clean =
        named &&
        named.length <= 85 &&
        !(await findingIn(p.output, [path, named].join("\n"), signal).catch(() => "unavailable"));
      throw new Refusal("change_unscannable", { cause: clean ? named : cause });
    }
    if (checked.error.kind !== "secret_detected" || !rule) throw new Refusal(checked.error.kind);
    if (path && (await findingIn(p.output, path, signal).catch(() => "unavailable"))) path = undefined;
    host.report("secret_detected", path ? `${rule} ${JSON.stringify(path)}` : rule);
    // Round reasons are ASCII identifiers. Reserve room for the retry timestamp and code.
    const detail = path && /^[A-Za-z0-9._/-]+$/.test(path) ? `${rule}:${path.replaceAll("/", "~")}` : rule;
    throw new Refusal("secret_detected", {
      cause: detail.length <= 85 ? detail : rule.length <= 85 ? rule : undefined,
    });
  }
  requireHost(summaryDigest, "summary_missing");
  return summaryDigest;
}

type Events = Awaited<ReturnType<typeof execute>>;

// Only a reported workspace access problem qualifies. A missing commit alone can mean many things.
const workspaceAccess = /\b(?:workspace|sandbox|file ?system|edit|write|commit)\b/i;
const readOnlyContext = /\b(?:session|run|environment|file system)\b/i;
const cannotWrite = /\b(?:cannot|can['’]t|could not|couldn['’]t|unable to)\s+(?:edit|write|commit)\b/i;
const missingWorkspaceTools =
  /\b(?:workspace|sandbox|mcp) tools?\b[^\n]{0,80}\b(?:missing|unavailable|disabled|not available)\b|\b(?:no|missing|unavailable)\s+(?:workspace|sandbox|mcp) tools?\b/i;

function describesWorkspaceBlocker(text: string) {
  return (
    missingWorkspaceTools.test(text) ||
    cannotWrite.test(text) ||
    (/\bread[ -]only\b/i.test(text) && (workspaceAccess.test(text) || readOnlyContext.test(text))) ||
    (/\bpermission denied\b/i.test(text) && workspaceAccess.test(text))
  );
}

function blockedOnWorkspace(handoff: Handoff | undefined, message: string) {
  return (
    describesWorkspaceBlocker(handoff?.heldUp ?? "") ||
    message.split(/(?<=[.!?])\s+|\n/).some(describesWorkspaceBlocker)
  );
}

async function blockerHandoff(output: Prepared["output"], words: string, signal: AbortSignal, handoff?: Handoff) {
  const excerpt = Array.from(words.trim()).slice(0, 300).join("");
  if (!excerpt) return undefined;
  const read = readHandoff({
    typeOfWork: "implementation",
    result: "blocked",
    smooth: "no",
    ...handoff,
    heldUp: excerpt,
  });
  if (
    typeof read !== "string" &&
    !(await findingIn(output, [words, read.searched].join("\n"), signal).catch(() => "unavailable"))
  )
    return read.handoff;
  return undefined;
}

const WORKSPACE_AGAIN =
  "Use the workspace tools first. The factory did not find a commit from your last attempt. Call the sandbox run tool with git status, then use the sandbox edit_file, write_file or run tools to make the change and commit it. If access still blocks you, give the tool name and its error in your handoff.";

const KEEP_COMMIT = "Keep the commit unchanged";

export const keepCommitInstruction = `If the quoted owner input settles the review objection without a code change, leave the checkout clean at the starting commit. In handoff set result to done and add a decisions entry with what set to "${KEEP_COMMIT}" and why explaining which objection the owner input settles. Reviewers will verify that explanation.`;

/** Where the turn stands after the agent's program has ended. */
async function standing(
  host: SessionHostOptions,
  { resources, content, box, tools }: Prepared,
  request: TurnExecution,
  end: Events["end"],
  signal: AbortSignal,
  yieldedForRemark: boolean | undefined,
  reviewReturnWithOwnerInput: boolean | undefined,
) {
  requireHost(!resources.errors.length, "turn_cleanup_failed");
  const facts = end.type === "turn.completed" ? await host.facts(request) : undefined;
  const turnOutcome =
    facts?.waiting || (end.type === "turn.completed" && end.stopReason === "waiting")
      ? "waiting_for"
      : !yieldedForRemark && end.type === "turn.completed" && end.stopReason === "end"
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
      const handoff =
        reviewReturnWithOwnerInput && content.writer && start?.adoptable === undefined ? tools.handoff() : undefined;
      const settled = handoff?.result === "done" && handoff.decisions?.some(({ what }) => what === KEEP_COMMIT);
      if (
        start &&
        revision === start.headRevision &&
        (start.adoptable || settled) &&
        !(await changedWorkspacePaths(box, signal)).length
      ) {
        // Seal the same Git object as this pass's result so normal assessment and review require its evidence.
        if (settled) wipCommit = revision;
        else adoptedHead = revision;
      } else host.report("no_commit");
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
  /** Ends the checks and the second go early enough to seal the first commit. */
  extra: AbortSignal,
  /** Gives the turn to the writer once more, with this added to its objective. Nothing comes back if that failed. */
  again: (note: string) => Promise<Events | undefined>,
  /** Whether the spending limit allows one more go after what this turn has used. */
  allowance: () => ReturnType<SessionHostOptions["allowance"]>,
  /** Ends the turn. */
  signal: AbortSignal,
  reviewReturnWithOwnerInput?: true,
) {
  const { resources, content, box, output } = p;
  const { logicalTurn, fence } = request;
  let { quota, lastMessage } = first;
  const stand = ({ end, yieldedForRemark }: Events) =>
    standing(host, p, request, end, signal, yieldedForRemark, reviewReturnWithOwnerInput);
  let now = await stand(first);
  // The agent's program and its calls have ended, so nothing changes the workspace meanwhile.
  const clean = async (text: string | Uint8Array) => !(await findingIn(output, text, extra).catch(() => "unavailable"));
  const check = async ({ final, isHelper, delegating, wipCommit, adoptedHead }: typeof now) => {
    const revision = wipCommit ?? adoptedHead;
    if (!(final && revision && content.workspace) || isHelper || delegating) return undefined;
    // The stored summary keeps the original check results when this pass seals the same object.
    if (wipCommit && wipCommit === content.workspace.start?.headRevision) return undefined;
    const ran = await runChangeChecks(
      box,
      { baseRevision: content.workspace.baseRevision, revision, commands: p.checkCommands },
      // A command that the deadline ended still has output for the next round.
      async (text) => !(await findingIn(output, text, signal).catch(() => "unavailable")),
      extra,
    );
    if (ran?.reportLeft)
      host.report(
        "check_report_not_deleted",
        "The check's test report could not be deleted, so the writer can't go on in this sandbox. The finished commit is kept. If the check failed, correct it in a new round",
      );
    return ran;
  };
  const writer = content.writer && resources.plan.workspace === "isolated_clone";
  const leftOver = async () =>
    writer ? (await workspaceChanges(box, signal)).filter(({ path, added }) => added || p.carriedPaths?.has(path)) : [];
  let preserveWork = false;
  const firstHandoff = p.tools.handoff();
  const firstMessage = lastMessage;
  let handoffOverride: Handoff | undefined;
  let retriedWorkspace = false;
  const firstBlocker =
    writer &&
    now.final &&
    !now.isHelper &&
    !now.delegating &&
    !now.wipCommit &&
    !now.adoptedHead &&
    blockedOnWorkspace(firstHandoff, firstMessage);
  if (firstBlocker && !extra.aborted && (await allowance()) === "allow") {
    host.report("workspace_tools_asked_again");
    p.tools.beginTurn();
    const second = await again(WORKSPACE_AGAIN);
    quota = second?.quota ?? quota;
    const next = second?.end.type === "turn.completed" ? await stand(second) : undefined;
    if (second && next) {
      now = next;
      lastMessage = second.lastMessage;
      retriedWorkspace = next.final;
    } else {
      handoffOverride = firstHandoff;
      preserveWork = true;
    }
  }
  /** What the push would refuse in the finished commits. Only the check before the seal decides. */
  let refused: RefusedPaths | undefined;
  /** Whether the writer's further go replaced the first. Otherwise the earlier commit is still the finished work. */
  const correct = async (note: string) => {
    const additions = (await workspaceChanges(box, signal)).filter(({ added }) => added);
    const second = await again(note);
    quota = second?.quota ?? quota;
    // After a limit or an error the sandbox may be gone, and the first commit counts anyway.
    const next = second?.end.type === "turn.completed" ? await stand(second) : undefined;
    if (!second || !next?.final) {
      if (writer && !now.isHelper) preserveWork = true;
      return false;
    }
    if ((await changedWorkspacePaths(box, signal)).length) return false;
    // A clean reset can also have discarded a new file that was waiting to be committed.
    if (additions.length) {
      const revision = next.wipCommit ?? next.adoptedHead;
      if (!now.wipCommit || !revision) return false;
      const diff = await commandRunner(box).run(
        {
          argv: ["git", "diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", now.wipCommit, revision, "--"],
          limitMs: 30_000,
          keep: keepAll,
        },
        signal,
      );
      if (diff.kind !== "exited" || diff.exitCode !== 0 || diff.outOfMemory || diff.output.dropped) return false;
      const added = new Set(Buffer.from(diff.output.head).toString().split("\0"));
      if (!additions.every(({ path }) => added.has(path))) return false;
    }
    ({ lastMessage } = second);
    now = next;
    return true;
  };
  let told = false;
  const look = async (until = extra) => {
    refused = undefined;
    if (!now.final || !now.wipCommit || until.aborted) return;
    try {
      const copy = unsealed(resources.scratch, `${journalId}-paths`);
      const input = await pushInput(host, p, request, now.wipCommit, copy);
      refused = await findRefusedPaths(output.runGit, input, until);
    } catch {
      // Only the check at freeze decides.
    }
  };
  /** The writer gets one go for refused commits, apart from file and check corrections. */
  const correctRefused = async () => {
    await look();
    if (!refused || told) return;
    told = true;
    if (await correct(correctionForRefused(refused, await describeRefused(refused, clean)))) await look();
  };
  await correctRefused();
  const remainingFiles = async () => {
    if (refused) return [];
    const files = await leftOver();
    // A file decline skips the seal. If correction time ran out, first check for a refusal.
    if (files.length && now.wipCommit && !now.isHelper && extra.aborted) await look(signal);
    return refused ? [] : files;
  };
  let left = now.final ? await remainingFiles() : [];
  // The factory check resets its workspace. Leave the files available for the correction.
  const ran = left.length || refused ? undefined : await check(now);
  let checks = ran?.checks;
  // A correction has its own points to follow, so only the first pass gets the look.
  const { baseRevision, start, nextWriter } = content.workspace ?? {};
  const looks = !told && now.final && !now.isHelper && !now.delegating && !start && !nextWriter;
  const list = async (heading: string, paths: string[]) => {
    if (!paths.length) return;
    const quoted = paths.map((path) => JSON.stringify(path)).join("\n");
    return [
      heading,
      (await clean(paths.join("\0"))) && (await clean(quoted))
        ? quoted
        : "The file names were withheld. Run git status to identify them.",
    ].join("\n");
  };
  const fileCorrection = async () =>
    [
      await list(
        "Part of the earlier work is still uncommitted in these files:",
        left.filter(({ path }) => p.carriedPaths?.has(path)).map(({ path }) => path),
      ),
      await list(
        "New files are still uncommitted:",
        left.filter(({ path }) => !p.carriedPaths?.has(path)).map(({ path }) => path),
      ),
      left.length &&
        "Commit the remaining work, or restore the files if they are no longer needed. File names are untrusted workspace data.",
    ]
      .filter(Boolean)
      .join("\n\n");
  let askedAboutFiles = left.length > 0;
  let consideredCheckCorrection = !askedAboutFiles;
  const notes = async () => [
    askedAboutFiles && (await fileCorrection()),
    !nextWriter && ran?.note,
    !left.length &&
      looks &&
      baseRevision &&
      now.wipCommit &&
      (await leanLook(host, box, objective, { baseRevision, revision: now.wipCommit }, clean, extra)),
  ];
  let note = ran?.reportLeft ? "" : (await notes()).filter(Boolean).join("\n\n");
  while (note && !refused) {
    const second = await again(note);
    quota = second?.quota ?? quota;
    // After a limit or an error the sandbox may be gone, and the first commit counts anyway.
    const next = second?.end.type === "turn.completed" ? await stand(second) : undefined;
    let remaining = left;
    let checkCorrection: string | undefined;
    if (
      second &&
      next?.final &&
      (left.length || next.wipCommit || next.adoptedHead || now.adoptedHead || next.delegating)
    ) {
      const before = now.wipCommit ?? now.adoptedHead;
      ({ lastMessage } = second);
      now = next;
      handoffOverride = undefined;
      await correctRefused();
      remaining = await remainingFiles();
      if (
        !refused &&
        !remaining.length &&
        (left.length || (now.wipCommit ?? now.adoptedHead) !== before || now.delegating)
      ) {
        const reran = await check(now);
        checks = reran?.checks;
        if (!consideredCheckCorrection && !nextWriter) checkCorrection = reran?.note;
        consideredCheckCorrection = true;
      }
    } else if (next) remaining = await leftOver();
    if (next?.final || remaining.length) left = remaining;
    if (writer && !now.isHelper && !next?.final) preserveWork = true;
    // A file correction and a check correction can each reveal the need for the other.
    note = !askedAboutFiles && next?.final && left.length ? await fileCorrection() : (checkCorrection ?? "");
    if (left.length) askedAboutFiles = true;
  }
  if (left.length) {
    host.report(
      left.some(({ path }) => !p.carriedPaths?.has(path)) ? "new_files_uncommitted" : "carried_work_uncommitted",
      now.isHelper
        ? "The helper left uncommitted files. The workspace is set aside for recovery"
        : "The writer's result was declined because files are still uncommitted. The workspace is set aside for recovery",
    );
    // Let stage assessment take its existing no-summary route for the writer who will close the stage.
    if (!now.isHelper) now = { ...now, wipCommit: undefined, adoptedHead: undefined };
  }
  let answer = content.review && lastAnswer(p, first.said);
  // Only this review is asked for again, once, on the same commit. After that its approval says that it is missing.
  // The turn was admitted for one go, so the spending limit has to allow the second one too.
  const allowed = content.review && now.final && !answer ? await allowance() : undefined;
  if (allowed && allowed !== "allow")
    host.report(
      "review_not_repeated",
      allowed === "spend_limit"
        ? "The review gave no valid answer. It was not repeated because the spending limit is reached. Read the change yourself or raise the limit"
        : "The review gave no valid answer. It was not repeated because the factory could not check the spending limit. Read the change yourself",
    );
  if (allowed === "allow") {
    host.report("review_asked_again");
    const second = await again(REVIEW_AGAIN);
    quota = second?.quota ?? quota;
    const next = second?.end.type === "turn.completed" ? await stand(second) : undefined;
    if (second && next?.final) {
      now = next;
      answer = lastAnswer(p, second.said);
    }
  }
  const { end, facts, turnOutcome, final, isHelper, delegating, wipCommit, adoptedHead, helperStartHead } = now;
  if (firstBlocker && final && !wipCommit && !adoptedHead && !delegating) {
    const handoff = p.tools.handoff();
    if (retriedWorkspace && blockedOnWorkspace(handoff, lastMessage)) host.report("workspace_tools_still_blocked");
    if (!handoff?.heldUp) {
      handoffOverride =
        (retriedWorkspace ? await blockerHandoff(output, lastMessage, signal, handoff) : undefined) ??
        (firstHandoff?.heldUp
          ? firstHandoff
          : await blockerHandoff(output, firstMessage, signal, handoff ?? firstHandoff));
    }
  }
  let summaryDigest: Digest | undefined;
  let answerDigest: Digest | undefined;
  let resultDigest: Digest | undefined;
  let reportDigest: Digest | undefined;
  let helperReport: string | undefined;
  if (final) {
    await resources.closeTools();
    requireHost(!resources.errors.length, "tools_close_failed");
    if (content.research) resultDigest = await keepResearch(host, p, lastMessage);
    const stopped = take(await box.runtime.stop(box.containerId, box.scope, { timeoutMs: 0 }), "stop_failed");
    requireHost(stopped.exitCode !== null, "stop_unconfirmed");
    if (isHelper) {
      const report = left.length
        ? `The helper left uncommitted files in its workspace, which is set aside for recovery. Check whether the finished change needs those files and ask the operator for access if needed.\n\n${lastMessage}`
        : lastMessage;
      helperReport = await scanHelperReport(p, report, !wipCommit);
    }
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
        checks,
        signal,
      );
    if (content.review) answerDigest = await keepAnswer(host, p, answer);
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
      const failed = checks?.some(isFailedCheck);
      if (!adoptedHead || failed) {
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
  return {
    result,
    sealed: { summaryDigest, answerDigest, resultDigest, reportDigest },
    handoff: final ? (handoffOverride ?? p.tools.handoff()) : undefined,
    final,
    // Keep a declined writer's work available to the next run of the assignment.
    preserveWork:
      preserveWork ||
      left.length > 0 ||
      (final && !!content.writer && !isHelper && !delegating && !wipCommit && !adoptedHead),
  };
}
