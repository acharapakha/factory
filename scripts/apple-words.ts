// The apps for Mac and iPhone say what the terminal says. This writes the terminal's own words as Swift, and cases that
// the Swift code has to answer like the terminal. The terminal's code is asked, never copied.
import { changeText } from "../apps/cli/src/change-text.ts";
import { ticketPreviewRefusal } from "../apps/cli/src/preview-refusal.ts";
import { missingWorkflowCommand } from "../apps/cli/src/program.ts";
import { FAMILIES, REASONS, reasonText } from "../apps/cli/src/reason-text.ts";
import { refusalMessage } from "../apps/cli/src/refusal-message.ts";
import { workText } from "../apps/cli/src/status-text.ts";
import { span } from "../apps/cli/src/usage-text.ts";
import { CRITICAL, FILES, fileCountPoint, HARMLESS, warningsIn } from "../apps/web/src/page/card-lines.ts";
import { FAILURES } from "../apps/web/src/page/queue-view.ts";
import { looks } from "../apps/web/src/page/view.ts";
import words from "./client-words/en.json" with { type: "json" };

type Facts = Parameters<typeof workText>[0];
type Task = Extract<Facts["work"]["tasks"], { variant: "known" }>["items"][number];

export const NOW = Date.parse("2030-01-02T12:00:00.000Z");
const at = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString();
const SOON = at(90);
const OVER = at(-30);
const minute = (instant: string) => `${instant.slice(0, 16).replace("T", " ")} UTC`;

/** What the apps know of an item, in the form of the cases that Swift reads. */
interface Case {
  readonly status: string;
  readonly lastChange?: string;
  readonly stage?: string;
  /** Absent when the tasks are unknown. */
  readonly tasks?: readonly { readonly state: string; readonly phase?: string }[];
  readonly endReason?: string;
  readonly waitUntil?: string;
  readonly waitsFor?: { readonly kind: string; readonly reason?: string };
  readonly merged?: boolean;
  /** Null when the inbox can't be read in full. */
  readonly openApprovals: number | null;
}

export function statusFacts(known: Case): Facts {
  const ids = {
    projectId: "project" as Facts["work"]["projectId"],
    itemId: "item" as Facts["work"]["itemId"],
  };
  const task = { assignmentId: "assignment" as Task["assignmentId"] };
  const run = { runId: "run" as NonNullable<Task["run"]>["runId"] };
  return {
    work: {
      ...ids,
      status: known.status,
      revision: "1",
      ...(known.lastChange && { lastTransitionAt: known.lastChange }),
      ...(known.stage && { stage: { stageId: known.stage, traversalSeq: 1, state: "running" } }),
      tasks: known.tasks
        ? {
            variant: "known",
            items: known.tasks.map(({ state, phase }) => ({
              ...task,
              state,
              ...(phase && { run: { ...run, phase } }),
            })),
            omitted: 0,
          }
        : { variant: "unknown" },
      openSteers: { variant: "unknown" },
      spend: { variant: "unknown" },
    },
    reason: {
      ...ids,
      ...(known.endReason && { endReason: known.endReason }),
      ...(known.waitUntil && { ciWaitUntil: known.waitUntil }),
    },
    progress: {
      ...ids,
      pullRequest: known.merged
        ? { variant: "known", repository: "owner/repository", number: 1, mergeRevision: "revision" }
        : { variant: "none" },
      ...(known.waitsFor && { waitsFor: known.waitsFor }),
    },
    review: {},
    approvals:
      known.openApprovals === null
        ? null
        : Array.from({ length: known.openApprovals }, () => ({
            approvalId: "approval",
            createdAt: at(-10),
            commit: undefined,
          })),
    usage: null,
    readable: false,
    project: undefined,
  };
}

interface Said {
  readonly now: string;
  readonly next: string;
  /** What the terminal offers with it, as commands. An app has buttons for them. */
  readonly offers: readonly string[];
}
function said(known: Case): Said {
  const [now = "", next = "", ...more] = workText(statusFacts(known), NOW).split("\n");
  if (!next.startsWith("Next: ")) throw new Error(`The terminal's second line is not what comes next: ${next}`);
  const offers = ["resume", "cancel"].filter((verb) =>
    more.some(
      (line) =>
        line.startsWith("  ") && line.endsWith(verb === "cancel" ? " cancel item --revision 1" : " resume item"),
    ),
  );
  return { now, next: next.slice("Next: ".length), offers };
}

const STAGES = { implement: "implement", validate: "validate", review: "review", other: "{stage}" };
/** One phase stands for all that the terminal tells in the same words. */
const PHASES = {
  preparing: "requested",
  working: "in_turn",
  interrupted: "recovering",
  question: "awaiting_input",
  permission: "awaiting_approval",
  finished: "completed",
  stopping: "stopping",
  stopped: "stopped",
  ended: "failed",
  unknown: "a_new_phase",
};
const CHECKS = {
  plain: undefined,
  neverStarted: "ci_never_started",
  missing: "ci_check_missing",
  missingNamed: "ci_check_missing:{names}",
  onlySkipped: "ci_only_skipped",
  other: "{reason}",
};

/** Every sentence, by the name that Swift looks it up with, and the facts that make the terminal say it. */
function situations(): Map<string, Case> {
  const all = new Map<string, Case>();
  const running = { status: "running", stage: "ship", openApprovals: 0 } as const;
  const waits = (name: string, kind: string, reason?: string) => {
    const waiting = { ...running, waitsFor: { kind, ...(reason && { reason }) } };
    all.set(name, waiting);
    all.set(`${name}.until`, { ...waiting, waitUntil: SOON });
  };
  all.set("workflowMissing", { ...running, waitsFor: { kind: "workflow_missing" } });
  all.set("delivered.unproven", { status: "closed", endReason: "workflow_end_unproven", openApprovals: 0 });
  all.set("slot", { ...running, waitsFor: { kind: "run_slot" } });
  waits("checkFailed", "checks", "ci_failed");
  waits("checkFailed.named", "checks", "ci_failed:{names}");
  for (const [name, reason] of Object.entries(CHECKS)) waits(`checks.${name}`, "checks", reason);
  waits("codeHost", "code_host");
  all.set("otherWait", { ...running, waitsFor: { kind: "{value}" } });
  all.set("waitOver", { ...running, waitUntil: OVER });
  all.set("merged", { ...running, merged: true });
  all.set("approval", { ...running, openApprovals: 1 });
  all.set("noStage", { status: "running", openApprovals: 0 });
  all.set("ship", running);
  for (const [stage, stageId] of Object.entries(STAGES)) {
    all.set(`agent.${stage}.none`, { ...running, stage: stageId });
    for (const [name, phase] of Object.entries(PHASES))
      all.set(`agent.${stage}.${name}`, { ...running, stage: stageId, tasks: [{ state: "running", phase }] });
  }
  all.set("brief", { ...running, stage: "brief", tasks: [{ state: "done", phase: "completed" }] });
  all.set("begins", { status: "ready", lastChange: at(-1), openApprovals: 0 });
  all.set("begins.late", { status: "ready", lastChange: at(-6), openApprovals: 0 });
  all.set("begins.unknown", { status: "ready", openApprovals: 0 });
  all.set("noType", { status: "awaiting_type", openApprovals: 0 });
  all.set("paused", { status: "paused", openApprovals: 0 });
  all.set("parked", { status: "parked_runtime", openApprovals: 0 });
  all.set("stopping", { status: "stopping", openApprovals: 0 });
  all.set("unknown", { status: "unknown", openApprovals: 0 });
  all.set("otherStatus", { status: "{value}", openApprovals: 0 });
  all.set("delivered", { status: "delivered", openApprovals: 0 });
  all.set("delivered.merged", { status: "delivered", merged: true, openApprovals: 0 });
  for (const end of ["failed", "cancelled"]) {
    all.set(end, { status: end, endReason: "{reason}", openApprovals: 0 });
    all.set(`${end}.unknown`, { status: end, openApprovals: 0 });
  }
  return all;
}

/** Facts that Swift must put into the terminal's words: each sentence with real values, and what is easily mixed up. */
export function statusCases(): readonly Case[] {
  const filled = [...situations().values()].map(
    (known): Case =>
      JSON.parse(
        JSON.stringify(known)
          .replaceAll("{names}", "unit:linux")
          .replaceAll("{stage}", "measure")
          // Swift has a sentence of its own for a reason without words.
          .replaceAll('"endReason":"{reason}"', '"endReason":"no_route"')
          .replaceAll(/\{(value|reason)\}/g, "something_new"),
      ),
  );
  const unsure = filled.map((known): Case => ({ ...known, openApprovals: null }));
  const running = { status: "running", stage: "implement", openApprovals: 0 } as const;
  const phases = ["admitting", "provisioning", "attached", "idle", "cancelled", "superseded", "suspended", "unknown"];
  const task = (state: string, phase?: string) => ({ state, ...(phase && { phase }) });
  return [
    ...filled,
    ...unsure,
    // The terminal keeps an unfamiliar reason code. The apps explain that they don't know it.
    ...["failed", "cancelled"].flatMap((status) =>
      [0, null].map((openApprovals) => ({ status, endReason: "something_new", openApprovals })),
    ),
    ...phases.map((phase): Case => ({ ...running, tasks: [task("running", phase)] })),
    ...["received", "triaging", "parked_migration", "closed"].map((status): Case => ({ status, openApprovals: 0 })),
    ...["ci_failed", "program_mismatch:hook_ran", "program_mismatch:new", "dispatch_lost"].map(
      (endReason): Case => ({ status: "failed", endReason, openApprovals: 0 }),
    ),
    { ...running, waitsFor: { kind: "checks", reason: "ci_failed:unit:lint" } },
    { ...running, waitsFor: { kind: "checks", reason: "ci_failed:unit" }, waitUntil: OVER },
    { ...running, waitsFor: { kind: "checks" }, waitUntil: OVER },
    { ...running, waitsFor: { kind: "code_host" }, waitUntil: OVER, openApprovals: 1 },
    { ...running, waitsFor: { kind: "resume" }, tasks: [task("running", "stopped")] },
    { ...running, merged: true, waitUntil: OVER },
    { ...running, tasks: [task("done", "completed"), task("running", "in_turn"), task("pending")] },
    { ...running, tasks: [task("running", "in_turn"), task("waiting_answer", "awaiting_input")] },
    { ...running, tasks: [task("done", "completed"), task("waiting_capacity", "requested")] },
    { ...running, tasks: [task("failed", "failed"), task("done", "completed")] },
    { ...running, tasks: [task("pending")] },
    { ...running, tasks: [] },
    { ...running, tasks: [task("running", "in_turn")], openApprovals: 2 },
  ];
}

const CHANGES = [
  "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-old\n+new\n",
  "+no line end",
  "+a\ttab and a \\ sign\n+plain \\ sign\n\n+cr\r\n",
  "+turned \u202e around\n+zero\u200bwidth\n+filler \u3164 and \ufe0f\n+\ufeffmark\n+soft\u00adhyphen\n+line\u2028end\n",
  "+tag \u{e0041}\n+emoji \u{1f469}\u200d\u{1f4bb}\n+é and e\u0301\n",
  `diff --git a/b.png b/b.png\nnew file mode 100644\nindex ${"0".repeat(64)}..debaecd2438cb088fbf5f4740c5b416a0eaecebcd32da9ba43828131a6300a72\n` +
    "GIT binary patch\nliteral 3\nKcmZQbOacG_Cji6%\n\nliteral 0\nHcmV?d00001\n\n" +
    `diff --git a/c b/c\nnew file mode 100644\nindex ${"0".repeat(64)}..2abe107e3b1b618efafa0df5e5f1118e5bf86694eb8c185741e67795ae314aa4\n` +
    "--- /dev/null\n+++ b/c\n@@ -0,0 +1 @@\n+c\n",
];
const NOT_UTF8 = [Uint8Array.of(43, 0xff, 92, 65, 10, 43, 0xc3, 10), Uint8Array.of(43, 0xed, 0xa0, 0x80, 9, 10)];

const CARDS: readonly (readonly string[])[] = [
  [
    "push a change and merge it. First what the change says about itself, then what would be done.",
    'Pull request title: "A title"',
    "Commits: 1, published with these messages:",
    '  0123456789ab "A message"',
    "  something else",
    "Files changed: 2",
    '  modified "a.txt"',
    "A new line of the factory",
    "  and what belongs to it",
    "Do these steps, each at most once:",
    "1. Push commit 0123456789ab",
    "3. Merge it into main",
    "4. Delete it",
  ],
  ["  an indented first line", "Files changed: ٣", "MAKE A CRITICAL CHANGE. A rule says so.", "  a rule"],
];

/** Refusals that come with no reason of their own. */
const REFUSALS = [
  ...["invalid_request", "unroutable", "quarantined", "scan_timeout", "IDEMPOTENCY_CONFLICT"].map(
    (code) => [code, refusalMessage(code)] as const,
  ),
  ["ambiguous_uncertain", ticketPreviewRefusal("ambiguous_uncertain")] as const,
];

/** All that Swift has to answer like the TypeScript code. */
export function wordCases(): string {
  const bytes = [...CHANGES.map((text) => new TextEncoder().encode(text)), ...NOT_UTF8];
  const cases = {
    now: new Date(NOW).toISOString(),
    status: statusCases().map((known) => ({ facts: known, ...said(known) })),
    reasons: [
      ...[...REASONS.keys(), "plan_rejected_x", "ci_failed:unit"].map((code) => ({ code, text: reasonText(code) })),
      ...REFUSALS.map(([code, text]) => ({ code, text: `${text} (${code})` })),
    ],
    changes: bytes.map((change) => ({ bytes: Buffer.from(change).toString("base64"), ...changeText(change) })),
    fileCounts: CARDS.flatMap((lines) =>
      [1, 2].map((files) => ({ lines, files, point: fileCountPoint(lines, files) })),
    ),
    cards: CARDS.flatMap((lines) =>
      [true, false].map((critical) => ({ lines, critical, warns: warningsIn(lines, critical) })),
    ),
    spans: [0, 1, 59, 60, 61, 2879, 2880, 10_000].map((minutes) => ({ minutes, text: span(minutes) })),
  };
  return `${JSON.stringify(cases, null, 1)}\n`;
}

const literal = (text: string) =>
  `"${text.replace(/[\\"]/g, "\\$&").replace(/[^ -~]/gu, (sign) => `\\u{${sign.codePointAt(0)?.toString(16)}}`)}"`;

/** Swift's engine takes more signs for a digit or a letter than JavaScript, so the classes are written out. */
const pattern = ({ source, flags }: RegExp) => {
  if (flags !== "") throw new Error(`Flags are not carried over: ${source}`);
  return literal(source.replaceAll("\\d", "[0-9]").replaceAll("\\w", "[A-Za-z0-9_]"));
};

const NOBODY = words.status.nobody;
/** A sentence with a name in the place of each value. */
function template(text: string): string {
  return text
    .replaceAll(reasonText("workflow_end_unproven"), "{reason}")
    .replaceAll(NOBODY, "{nobody}")
    .replaceAll(minute(SOON), "{until}")
    .replaceAll(minute(OVER), "{until}");
}

export function wordsSwift(): string {
  const sentences = [...situations()].map(([name, known]) => {
    const { now, next, offers } = said(known);
    const offered = offers.length ? `, offers: [${offers.map((offer) => `.${offer}`).join(", ")}]` : "";
    return `    ${literal(name)}: Sentence(now: ${literal(template(now))}, next: ${literal(template(next))}${offered}),`;
  });
  const reasons = [...REASONS, ...REFUSALS].map(([code, text]) => `    ${literal(code)}: ${literal(text)},`);
  const families = FAMILIES.map(([start, text]) => `    (${literal(start)}, ${literal(text)}),`);
  const failures = Object.entries(FAILURES).map(([code, text]) => `    ${literal(code)}: ${literal(text)},`);
  const attention = Object.entries(looks).map(
    ([state, { word, mark }]) => `    ${literal(state)}: (word: ${literal(word)}, mark: ${literal(mark)}),`,
  );
  const harmless = HARMLESS.map(([head, below]) => `    (${pattern(head)}, ${below ? pattern(below) : "nil"}),`);
  return `// Written by scripts/apple-generate.ts from the words of the terminal and of the board. Don't edit it.

enum Words {
  struct Sentence: Sendable {
    let now: String
    let next: String
    var offers: Set<ItemAction> = []
  }
  static let missingWorkflowCommand = ${literal(missingWorkflowCommand("{project}", "{item}", "{revision}"))}
  /// Stands for \`{nobody}\` when the inbox was read in full and holds nothing for the item.
  static let nobody = ${literal(NOBODY)}
  static let sentences: [String: Sentence] = [
${sentences.join("\n")}
  ]
  static let reasons: [String: String] = [
${reasons.join("\n")}
  ]
  static let reasonFamilies: [(start: String, text: String)] = [
${families.join("\n")}
  ]
  static let trackerFailures: [String: String] = [
${failures.join("\n")}
  ]
  static let attention: [String: (word: String, mark: String)] = [
${attention.join("\n")}
  ]
  /// The lines of a request that are no warning, each with the lines below it that are none either.
  static let harmlessLines: [(line: String, below: String?)] = [
${harmless.join("\n")}
  ]
  static let criticalLine = ${pattern(CRITICAL)}
  static let filesLine = ${pattern(FILES)}
}
`;
}
