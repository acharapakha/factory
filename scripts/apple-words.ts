// The apps for Mac and iPhone say what the terminal says. This writes the terminal's own words as Swift, and cases that
// the Swift code has to answer like the terminal. The terminal's code is asked, never copied.
import { ticketPreviewRefusal } from "../apps/cli/src/preview-refusal.ts";
import { refusalMessage } from "../apps/cli/src/refusal-message.ts";
import { workText } from "../apps/cli/src/status-text.ts";
import instanceApi from "../packages/contracts/documents/openapi.instance.v1.json" with { type: "json" };
import words from "../packages/contracts/src/words/en.json" with { type: "json" };
import {
  CRITICAL,
  changeText,
  FAILURES,
  FAMILIES,
  FILES,
  fileCountPoint,
  HARMLESS,
  looks,
  missingWorkflowCommand,
  OLDER_FACTORY,
  PROJECTS_FOR_OWNER,
  projectClosed,
  projectLook,
  projectRefusal,
  projectStartQuestion,
  projectStopQuestion,
  projectText,
  REASONS,
  reasonText,
  span,
  warningsIn,
} from "../packages/contracts/src/words/index.ts";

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
  readonly hasPullRequest?: boolean;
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
      pullRequest:
        known.merged || known.hasPullRequest
          ? {
              variant: "known",
              repository: "owner/repository",
              number: 1,
              ...(known.merged && { mergeRevision: "revision" }),
            }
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
  betweenTurns: "idle",
  collectingResult: "finishing",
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
  targetBroken: "ci_base_failed",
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
  all.set("mainRepair", { ...running, waitsFor: { kind: "main_repair", reason: "main_repair:unit" } });
  all.set("workflowMissing", { ...running, waitsFor: { kind: "workflow_missing" } });
  all.set("delivered.unproven", { status: "closed", endReason: "workflow_end_unproven", openApprovals: 0 });
  all.set("slot", { ...running, waitsFor: { kind: "run_slot" } });
  waits("checkFailed", "checks", "ci_failed");
  waits("checkFailed.named", "checks", "ci_failed:{names}");
  for (const [name, reason] of Object.entries(CHECKS)) waits(`checks.${name}`, "checks", reason);
  waits("codeHost", "code_host");
  waits("mergeQueue", "checks", "in_merge_queue");
  all.set("otherWait", { ...running, waitsFor: { kind: "{value}" } });
  all.set("waitOver", { ...running, waitUntil: OVER });
  all.set("merged", { ...running, merged: true });
  all.set("approval", { ...running, openApprovals: 1 });
  all.set("noStage", { status: "running", openApprovals: 0 });
  all.set("ship", { ...running, hasPullRequest: true });
  all.set("preparePullRequest", running);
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
  all.set("takenOver", { status: "taken_over", openApprovals: 0 });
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
    { status: "taken_over", openApprovals: 1 },
    ...["failed", "cancelled"].flatMap((status) =>
      [0, null].map((openApprovals) => ({ status, endReason: "something_new", openApprovals })),
    ),
    ...phases.map((phase): Case => ({ ...running, tasks: [task("running", phase)] })),
    ...["received", "triaging", "parked_migration", "closed"].map((status): Case => ({ status, openApprovals: 0 })),
    ...["ci_failed", "program_mismatch:hook_ran", "program_mismatch:new", "dispatch_lost"].map(
      (endReason): Case => ({ status: "failed", endReason, openApprovals: 0 }),
    ),
    { ...running, waitsFor: { kind: "checks", reason: "ci_failed:unit:lint" } },
    { ...running, endReason: "returned:repair-2-check:unit", tasks: [task("running", "in_turn")] },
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

type Project = Parameters<typeof projectText>[0];
const { InstanceProjectState_v1: states, ProjectRequestProblemCode_v1: codes } = instanceApi.components.schemas;
const closings = instanceApi.components.schemas.InstanceProjects_v1.properties.closedBecause["x-extensible-enum"];
const ACTIONS = ["add", "stop", "start"] as const;
const CODES = [
  "unroutable",
  "stale_revision",
  "invalid_request",
  "POLICY_STORE_UNAVAILABLE",
  "IDEMPOTENCY_CONFLICT",
  "access_denied",
  "quarantined",
  "scan_timeout",
  "unknown",
];

/** What a sentence about a project can depend on beside its state or its problem. */
const FLAGS = ["change", "subject", "ticket", "similar", "restart", "going", "hosts", "noHosts"] as const;
type Flag = (typeof FLAGS)[number];
interface ProjectFacts {
  readonly row: Project;
  readonly closedBecause?: string;
}
function projectFacts(word: string, isProblem: boolean, flags: readonly Flag[]): ProjectFacts {
  const has = (flag: Flag) => flags.includes(flag);
  const problem = {
    step: "{step}",
    code: word,
    ...(has("subject") && { subject: "{subject}" }),
    ...(has("ticket") && { ticket: "{ticket}" }),
    ...(has("similar") && { matches: [{ key: "KEY", name: "name" }] }),
  };
  const row = {
    name: "{name}",
    state: !isProblem ? word : has("going") ? "setting_up" : "refused",
    ...(has("change") ? { changeOf: "{project}" } : { repository: "{repository}", linearTeam: "{team}" }),
    ...(isProblem && { problem }),
    ...((has("hosts") || has("noHosts")) && {
      found: {
        repository: "acme/docs",
        account: "acme",
        baseBranch: "main",
        team: { key: "KEY", name: "name" },
        profile: "main",
        model: "model",
        effort: "high",
        workType: "ticket",
        allowedHosts: [],
        approvedHosts: has("hosts") ? ["{hosts}"] : [],
        skippedPaths: [],
      },
    }),
  };
  return { row: row as Project, ...(has("restart") && { closedBecause: "restart_needed" }) };
}

/** Each sentence with a name in the place of each value, by its state or code and by those facts that it depends on. */
function projectSentences(word: string, isProblem: boolean) {
  const text = (flags: readonly Flag[]) => {
    const { row, closedBecause } = projectFacts(word, isProblem, flags);
    return projectText(row, closedBecause).replaceAll('KEY ("name")', "{teams}").replaceAll('"{team}"', "{team}");
  };
  const sets = (of: readonly Flag[]) =>
    Array.from({ length: 2 ** of.length }, (_, set) => of.filter((_, i) => set & (1 << i)));
  const matters = FLAGS.filter((flag) =>
    sets(FLAGS.filter((other) => other !== flag)).some((others) => text(others) !== text([...others, flag])),
  );
  return {
    matters,
    sentences: sets(matters).map((flags) => ({ name: [word, ...flags].join("."), text: text(flags) })),
  };
}

function projectCases() {
  const known = [
    ...[...states["x-extensible-enum"], "added"].map((word) => [word, false] as const),
    ...[...codes["x-extensible-enum"], "added"].map((word) => [word, true] as const),
  ];
  const teams = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ key: `DOC${i}`, name: `Docs "${i}" / Ä\\` }));
  const facts = known.flatMap(([word, isProblem]) =>
    [
      [],
      ["change"],
      ["subject", "ticket", "similar"],
      ["restart"],
      ["change", "subject", "restart"],
      ["going"],
      ["hosts"],
      ["noHosts"],
    ].map((flags) => {
      const { row, closedBecause } = projectFacts(word, isProblem, flags as Flag[]);
      const filled: Project = JSON.parse(
        JSON.stringify(row)
          .replaceAll("{name}", "docs")
          .replaceAll("{repository}", "https://github.com/acme/docs")
          .replaceAll("{team}", 'Docs \\"one\\" / Ä')
          .replaceAll("{subject}", "site")
          .replaceAll('"{hosts}"', '"docs.example.org","registry.npmjs.org"')
          .replaceAll("{ticket}", "DOC-12")
          .replaceAll("{step}", "repository_copy"),
      );
      const { problem } = filled;
      const matches = problem?.matches && teams(word === "team_ambiguous" ? 12 : 2);
      return {
        row: { ...filled, ...(problem && { problem: { ...problem, ...(matches && { matches }) } }) } as Project,
        closedBecause,
      };
    }),
  );
  return {
    rows: facts.map(({ row, closedBecause }) => ({ row, closedBecause, text: projectText(row, closedBecause) })),
    refusals: ACTIONS.flatMap((action) =>
      CODES.flatMap((code) =>
        [undefined, "DOC-12"].map((ticket) => ({ action, code, ticket, text: projectRefusal(action, code, ticket) })),
      ),
    ),
    closed: [...closings, "added"].map((because) => ({ because, text: projectClosed(because) })),
    looks: [...states["x-extensible-enum"], "added"].map((state) => ({ state, text: projectLook(state) })),
  };
}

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
    projects: projectCases(),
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
  const spoken = [
    ...[...states["x-extensible-enum"], "unknown_state"].map((word) => projectSentences(word, false)),
    ...[...codes["x-extensible-enum"], "unknown_problem"].map((word) => projectSentences(word, true)),
  ];
  const table = (entries: readonly (readonly [string, string])[]) =>
    entries.map(([key, text]) => `    ${literal(key)}: ${literal(text)},`).join("\n");
  const projects = table(spoken.flatMap(({ sentences }) => sentences.map(({ name, text }) => [name, text] as const)));
  const depends = spoken
    .filter(({ matters }) => matters.length > 0)
    .map(({ matters, sentences }) => `    ${literal(sentences[0]?.name ?? "")}: [${matters.map(literal).join(", ")}],`);
  const refusals = ACTIONS.flatMap((action) =>
    CODES.flatMap((code) => {
      const [text, named] = [projectRefusal(action, code), projectRefusal(action, code, "{ticket}")];
      const name = `${action}.${code}`;
      return [[name, text] as const, ...(named === text ? [] : [[`${name}.ticket`, named] as const])];
    }),
  );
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
  /// By the state or the code of the problem, then by those facts of \`projectFacts\` that hold.
  static let projects: [String: String] = [
${projects}
  ]
  static let projectFacts: [String: [String]] = [
${depends.join("\n")}
  ]
  static let projectLooks: [String: String] = [
${table([...states["x-extensible-enum"], "unknown"].map((state) => [state, projectLook(state)]))}
  ]
  static let projectsClosed: [String: String] = [
${table([...closings, "unknown"].map((because) => [because, projectClosed(because)]))}
  ]
  static let projectRefusals: [String: String] = [
${table(refusals)}
  ]
  static let projectStopQuestion = ${literal(projectStopQuestion("{name}"))}
  static let projectStartQuestion = ${literal(projectStartQuestion("{name}"))}
  static let projectsForOwner = ${literal(PROJECTS_FOR_OWNER)}
  static let olderFactory = ${literal(OLDER_FACTORY)}
  static let criticalLine = ${pattern(CRITICAL)}
  static let filesLine = ${pattern(FILES)}
}
`;
}

if (import.meta.main) {
  console.log(JSON.stringify({ swift: wordsSwift(), cases: wordCases() }));
}
