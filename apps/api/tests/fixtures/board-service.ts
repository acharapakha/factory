import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { ClientPrincipal } from "@acharapakha/factory-contracts";
import { approvalScopeDigest, digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import type { createClient } from "@acharapakha/factory-contracts/sdk";
import type { ClientAuth } from "@acharapakha/factory-ports/client-auth";
import { principal } from "./client-sessions.ts";

type Client = ReturnType<typeof createClient>;
type Row = Awaited<ReturnType<Client["listWork"]>>["items"][number];
type Approval = Awaited<ReturnType<Client["getApproval"]>>;
type Page = Awaited<ReturnType<Client["getInbox"]>>;
const valid = <T>(path: string): T =>
  JSON.parse(
    readFileSync(new URL(`../../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"),
  ).value;

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000 - 5_000).toISOString();
const PULL = "https://github.com/example-org/example-repo/pull/";
interface Told {
  readonly title?: string;
  readonly revision?: string;
  readonly minutes?: number;
  readonly status?: Row["status"]["status"];
  readonly stage?: string;
  readonly phase?: string;
  readonly endReason?: string;
  readonly pull?: number;
  readonly waitsFor?: Row["progress"]["waitsFor"];
  /** How many minutes are left for the checks. */
  readonly waitsOn?: number;
}

function row(number: number, told: Told): Row {
  const { title, revision = "1", minutes, status = "running", stage, phase, endReason, pull, waitsFor, waitsOn } = told;
  const { projectId, spend, openSteers } = valid<Row["status"]>("work/WorkStatus/waiting");
  const itemId = `item-${number}` as Row["status"]["itemId"];
  const common = { projectId, itemId };
  const run = phase && { assignmentId: "task-1", state: "unknown", run: { runId: `run-${number}`, phase } };
  return {
    ticket: {
      key: `EX-${number}`,
      ...(title !== undefined && { title }),
      labels: { untrusted: true, sensitive: false, uSources: ["ticket-1"], sSources: [] },
    },
    startedAt: ago((minutes ?? 0) + 30),
    status: {
      ...common,
      ...(status !== "unknown" && { revision }),
      status,
      ...(minutes !== undefined && { lastTransitionAt: ago(minutes) }),
      ...(stage !== undefined && { stage: { stageId: stage, traversalSeq: 1, state: "unknown" } }),
      tasks: run ? { variant: "known", items: [run], omitted: 0 } : { variant: "unknown" },
      openSteers,
      spend,
    } as Row["status"],
    reason: {
      ...common,
      ...(endReason !== undefined && { endReason }),
      ...(waitsOn !== undefined && { ciWaitUntil: ago(-waitsOn) }),
    },
    progress: {
      ...common,
      pullRequest:
        pull === undefined
          ? { variant: "none" }
          : { variant: "known", repository: "example-org/example-repo", number: pull, url: PULL + pull },
      ...(waitsFor && { waitsFor }),
    },
  };
}

/** Items in every state that the board tells apart. Two of them wait for an approval, and one of these is critical. */
const ITEMS: readonly Told[] = [
  { title: "Keep the export of a large project from timing out", minutes: 4, stage: "implement", phase: "in_turn" },
  { title: "Drop the old audit columns", minutes: 21, stage: "ship" },
  { title: "Say which file a failed import stopped at", minutes: 47, stage: "ship" },
  { title: "Ask before a draft is thrown away", minutes: 130, stage: "implement", phase: "awaiting_input" },
  { title: "Speed up the search", minutes: 9, stage: "ship", pull: 41, waitsFor: { kind: "checks" } },
  {
    title: "Sort the invoices by date",
    minutes: 12,
    stage: "ship",
    pull: 40,
    waitsFor: { kind: "checks", reason: "ci_failed:unit_test" },
    waitsOn: 18,
  },
  { title: "<img src=x onerror=alert(1)>", minutes: 1, waitsFor: { kind: "run_slot" }, stage: "implement" },
  { title: "Start the nightly report earlier", minutes: 900, status: "received" },
  { status: "unknown" },
  { title: "Fix the typo in the welcome mail", minutes: 2, status: "closed", pull: 38 },
  { title: "Move the settings page", minutes: 2900, status: "failed", endReason: "ci_failed", pull: 37 },
  { title: "Try another font", minutes: 9000, status: "cancelled" },
];

const STOPPED: Partial<Told> = { stage: "implement", phase: "stopped", waitsFor: { kind: "resume" } };
/** What some scenarios change about the second item. */
const OF_THE_SECOND: Readonly<Record<string, Partial<Told>>> = {
  "next-step": { revision: "2", minutes: 0 },
  stopping: { status: "stopping" },
  stopped: STOPPED,
  "one-stopping": { status: "stopping" },
  "one-stopped": STOPPED,
};

const TOKENS = { new_input_tokens: 12_300, cached_input_tokens: 812_000, output_tokens: 5_400 };
/** What the first items used. All others used nothing yet. */
const USED: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "item-1": { agent_seconds: 7_500, turns: 1, turns_without_tokens: 1 },
  "item-2": { agent_seconds: 840, turns: 3, turns_without_tokens: 1, ...TOKENS },
  "item-3": { agent_seconds: 840, turns: 3, turns_without_tokens: 0, ...TOKENS },
};
function spendOf(itemId: string) {
  const amounts = USED[itemId] ?? { agent_seconds: 0, turns: 0, turns_without_tokens: 0 };
  const quantitiesByUnit = Object.entries(amounts).map(([unit, quantity]) => ({
    unit,
    quantity,
    measurementQuality: "reported",
  }));
  return {
    projectId: "proj-1",
    rootItemId: itemId,
    asOfCursor: "9",
    scope: "own",
    includedItemIds: [itemId],
    byItem: [{ itemId, totalsByCurrency: [], quantitiesByUnit }],
    totalsByCurrency: [],
    quantitiesByUnit,
    estimatedComponents: [],
    unavailableComponents: [{ itemId, usageId: "use-1" }],
    completeness: "incomplete",
    gaps: ["unavailable_cost"],
    evidenceRefs: [],
  };
}

const digestOf = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
interface Asked {
  readonly number: number;
  readonly hits: readonly JsonValue[];
}
const DATA_LOSS = {
  rule: "stored_data",
  reason: "A revert does not bring the data back.",
  subjects: ["db/2.sql", "db/\u{fe0f}2.sql\n\t\u202e"],
  subjectCount: 2,
};
const ASKED: readonly Asked[] = [
  { number: 2, hits: [DATA_LOSS] },
  { number: 3, hits: [] },
];

/** What a reader has to see through: hidden signs, a byte that is no text, and a file that has no lines. */
const TRICKY = Buffer.concat([
  Buffer.from(
    [
      "diff --git a/db/2.sql b/db/2.sql",
      "--- a/db/2.sql",
      "+++ b/db/2.sql",
      "@@ -1,2 +1,2 @@",
      "-select 1;",
      "+drop table audit_old; -- \u202eelbat a ton\u200b",
      `+${"a long line without an end ".repeat(12)}`,
      " <script>alert(1)</script>",
      "+",
    ].join("\n"),
  ),
  Buffer.from([0xff, 0x0a]),
  Buffer.from("diff --git a/logo.png b/logo.png\nGIT binary patch\nliteral 3\nabc\n"),
]);
/** More lines than a page shows. */
const LONG = Buffer.from(
  `diff --git a/names.txt b/names.txt\n@@ -0,0 +1,6000 @@\n${Array.from({ length: 6_000 }, (_, index) => `+name ${index + 1}\n`).join("")}`,
);
const REPLACED = Buffer.from("diff --git a/db/2.sql b/db/2.sql\n@@ -1 +1 @@\n-select 1;\n+drop table invoices;\n");
const changeOf = (number: number, scenario: string) =>
  number !== 2 ? LONG : scenario === "changed" ? REPLACED : TRICKY;
/** The words of a real card, at a real card's length. The two changes differ only in what they are about. */
function wouldOf(number: number, change: Uint8Array, critical: boolean): string {
  const title = ITEMS[number - 1]?.title ?? "";
  const files = [
    ...Buffer.from(change)
      .toString("latin1")
      .matchAll(/^diff --git a\/(.*) b\/\1$/gm),
  ].map(([, name]) => name);
  const body = [
    "What it is for: whoever looks after the data sees at once what is left of the old way and what replaces it.",
    "## What changed\n- The reader gives back the place instead of throwing.\n- The page shows it, with a link.\n- The report keeps it, so that a later look finds it too.",
    "## How it was tested\n- Unit tests for the reader and the report.\n- By hand with a broken file.",
    "## Limits\nA file that can't be opened at all is named without a line.",
  ].join("\n\n");
  return [
    ...(critical
      ? [
          "MAKE A CRITICAL CHANGE. Nobody but you should approve it:",
          '  A revert does not bring the data back. In: "db/2.sql"',
          "It would also:",
        ]
      : []),
    "push a change and merge it. First what the change says about itself, then what would be done.",
    `Pull request title: ${JSON.stringify(title)}`,
    `Pull request text: ${JSON.stringify(body)}`,
    "Commits: 1, published with these messages:",
    `  0123456789ab ${JSON.stringify(`${title}\n\nThe reader gives back the place instead of throwing.\n`)}`,
    `Files changed: ${files.length}`,
    ...files.map((file) => `  modified "${file}"${file?.endsWith(".png") ? " (binary)" : " +6 -2"}`),
    "Workflow jobs that each step can start, as the workflow files say, also after another workflow's run. Jobs that start in any other way are not looked for:",
    "  The push: none.",
    "  The pull request:",
    '    "unit_test" of ".github/workflows/ci.yml"',
    "  The merge: none.",
    "Do these steps, each at most once:",
    `1. Push commit ${"0123456789abcdef".repeat(4)} to the branch "factory/ex-${number}" of example-org/example-repo.`,
    '2. Open a pull request into "main".',
    `3. Merge it into "main" at ${"0".repeat(63)}1 (method: squash).`,
    'Checks before the merge: these must pass: "unit_test". Every check that the target branch requires must be there. No check may fail or still be running. Others may be skipped or neutral.',
    "Checks now: not started for this commit.",
    "The ticket's code and address were searched for in all of this and in every added line, and not found.",
    "Not searched for: other words of the ticket. Compare the texts above and the files yourself.",
    "Not checked: changes to files that were hidden from the agent, changes to contract tests that nobody agreed to, and code taken over from an experiment.",
    ...(critical
      ? []
      : [
          "No fixed rule calls this change critical. The rules look above all for what can't be taken back, not for mistakes.",
        ]),
    "No second agent checked this change. Only you and the repository's checks stand before the merge.",
  ].join("\n");
}

function viewOf({ number, hits }: Asked, scenario: string): Approval {
  const { voidCause: _, successorApprovalId: _next, ...view } = valid<Approval>("human-desk/ApprovalView/replacement");
  const [diff] = view.bundle.items;
  if (!diff) throw new Error("The approval fixture names no evidence");
  const { scopeDigest: _digest, ...scope } = {
    ...view.scope,
    policyRevision: `pol-${number}${["changed", "other-rules"].includes(scenario) ? `-${scenario}` : ""}`,
  };
  const scopeDigest = approvalScopeDigest(scope);
  const change = { ...diff, digest: digestOf(changeOf(number, scenario)) };
  const mark = {
    variant: "other",
    digest: digest({ hits }),
    ref: { ...diff.ref, kind: "critical_mark", id: "mark-1" },
  };
  return {
    ...view,
    entryId: `entry-${number}`,
    state: "pending",
    title: `Merge the change for EX-${number} into main`,
    consequences: { ...view.consequences, approve: wouldOf(number, changeOf(number, scenario), hits.length > 0) },
    actions:
      scenario === "undecidable"
        ? []
        : [
            {
              operationId: "SubmitApprovalDecision",
              targetId: `appr-${number}`,
              expectedDigest: scopeDigest,
              stepUpRequired: true,
            },
          ],
    scope: { ...scope, approvalId: `appr-${number}`, scopeDigest },
    bundle: { ...view.bundle, items: [change, ...view.bundle.items.slice(1), mark] },
  } as Approval;
}

type Answer = (scenario: string, input: { readonly refresh?: string }) => unknown;
/** A project without a tracker. */
const noQueue: Answer = () => ({ projectId: "proj-1", asking: false });

/** The scenarios with one open item, and which it is. */
const ONE_OPEN: Readonly<Record<string, number>> = { "one-open": 0, "one-stopped": 1, "one-stopping": 1 };
/** The scenarios in which every item has ended. */
const NONE_OPEN = ["all-ended", "all-read", "one-waits", "old", "just-failed", "queue-away"];

/** The factory as the board sees it. A message with a scenario's name changes what it answers from then on. */
export function boardFixture(queue = noQueue) {
  let scenario = "usual";
  process.on("message", (message) => {
    scenario = String(message);
    process.send?.("changed");
  });
  const options = {
    host: "127.0.0.1",
    port: 0,
    clientAuth: (credential: string): ClientAuth<ClientPrincipal> => ({
      async authenticate() {
        return credential === "synthetic-alice" && scenario !== "revoked"
          ? { ok: true, value: principal("alice") }
          : { ok: false, error: "unauthenticated" };
      },
    }),
    visibleProjects: () => [{ projectId: "proj-1", name: "one" }],
  };
  // After "decided" the first one no longer waits. Its item goes on.
  const waiting = () =>
    ["empty", "all-ended", "stopped", "one-stopped"].includes(scenario)
      ? []
      : scenario.startsWith("decided")
        ? ASKED.slice(1)
        : ASKED;
  const asked = (id: string | undefined) => ASKED.find(({ number }) => `appr-${number}` === id);
  type Binding = readonly [
    string,
    (caller: ClientPrincipal, input: unknown, params: Readonly<Record<string, string>>) => unknown,
  ];
  const bindings: Binding[] = [
    ["GetTicketQueue", (_caller, input) => queue(scenario, input as { refresh?: string })],
    [
      "ListWork",
      () => {
        if (scenario === "no-work-list") throw new Error("The list of work is away");
        const rows = ITEMS.map((told, index) =>
          row(index + 1, { ...told, ...(index === 1 ? OF_THE_SECOND[scenario] : undefined) }),
        );
        return {
          projectId: "proj-1",
          items:
            scenario === "empty"
              ? []
              : rows.filter(
                  (_, index) =>
                    index >= 9 ||
                    index === ONE_OPEN[scenario] ||
                    !(scenario in ONE_OPEN || NONE_OPEN.includes(scenario)),
                ),
          ...(["usual", "all-ended"].includes(scenario) && { next: "aXRlbS0x" }),
        };
      },
    ],
    [
      "GetInbox",
      () => {
        if (scenario === "no-inbox") throw new Error("The inbox is away");
        const page = valid<Page>("human-desk/DeskPage/basic");
        const [entry] = page.entries;
        if (!entry) throw new Error("The inbox fixture has no entry");
        const entries = waiting().map((each) => {
          const shown = viewOf(each, scenario);
          const { projectId, entryId, revision, labels, provenanceRef, disclosureScopeRef } = shown;
          const value = { variant: "inline", data: { variant: "approval", view: shown } };
          return {
            ...entry,
            projectId,
            entryId,
            revision,
            createdAt: ago(each.number === 2 ? 20 : 45),
            thread: { itemId: `item-${each.number}` },
            links: [],
            actions: [],
            body: { schemaId: entry.body.schemaId, value, labels, provenanceRef, disclosureScopeRef },
          };
        });
        const { next: _, ...rest } = page;
        return { ...rest, entries, ...(scenario === "decided-unread" && { next: "more" }) };
      },
    ],
    [
      "GetApprovalMark",
      (_caller, _input, { id }) => {
        const found = asked(id);
        if (!found) return undefined;
        const { hits } = found;
        const { scopeDigest } = viewOf(found, scenario).scope;
        const state = hits.length ? "critical" : "not_critical";
        return { projectId: "proj-1", approvalId: id, scopeDigest, state, mark: { hits } };
      },
    ],
  ];
  bindings.push(
    [
      "GetSpend",
      (_caller, _input, { id = "" }) => {
        if (scenario === "next-step") throw new Error("The usage is away");
        return spendOf(id);
      },
    ],
    [
      "GetApproval",
      (_caller, _input, { id }) => {
        const found = asked(id);
        return found && viewOf(found, scenario);
      },
    ],
    [
      "GetEntryEvidence",
      (_caller, _input, { entryId, id }) => {
        const found = asked(entryId);
        if (!found || scenario === "no-change") throw new Error("The change is away");
        const { projectId, labels, provenanceRef, disclosureScopeRef } = viewOf(found, scenario);
        const bytes = scenario === "other-change" ? Buffer.from("+something else\n") : changeOf(found.number, scenario);
        return {
          projectId,
          entryId,
          memberId: id,
          mediaType: "text/x-diff",
          byteCount: bytes.length,
          digest: digestOf(changeOf(found.number, scenario)),
          bytes: bytes.toString("base64"),
          labels,
          provenanceRef,
          disclosureScopeRef,
        };
      },
    ],
  );
  return { options, bindings };
}
