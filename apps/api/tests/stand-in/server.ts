import { readFileSync } from "node:fs";
import type { Server } from "node:http";
import {
  type ClientPrincipal,
  type InboxInput,
  type ProjectId,
  validateItemId,
  type WorkListInput,
} from "@acharapakha/factory-contracts";
import {
  approvalScopeDigest,
  digest,
  digestBytes,
  type JsonValue,
  stepScopeDigest,
} from "@acharapakha/factory-contracts/digest";
import type { createClient } from "@acharapakha/factory-contracts/sdk";
import type { ClientAuth } from "@acharapakha/factory-ports/client-auth";
import { principal } from "../fixtures/client-sessions.ts";
import { queueAnswers } from "../fixtures/queue-answers.ts";
import { approvalCommands, type Binding, commandReceipts, type Problem } from "./approvals.ts";
import { DOCS, LIFECYCLE, projectCommands, SHOP } from "./projects.ts";

type Client = ReturnType<typeof createClient>;
type Row = Awaited<ReturnType<Client["listWork"]>>["items"][number];
type Approval = Awaited<ReturnType<Client["getApproval"]>>;
type Page = Awaited<ReturnType<Client["getInbox"]>>;
const PROJECT = "proj-1" as ProjectId;
/** A fixture, as if it were about this project. */
const valid = <T>(path: string, projectId: ProjectId): T =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url),
      "utf8",
    ).replaceAll(JSON.stringify(PROJECT), JSON.stringify(projectId)),
  ).value;

const cursorOf = (id: string) => Buffer.from(id).toString("base64url");
function inboxCursor(cursor: string): [number, string] | undefined {
  try {
    const pair: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (Array.isArray(pair) && pair.length === 2 && Number.isSafeInteger(pair[0]) && typeof pair[1] === "string")
      return [pair[0], pair[1]];
  } catch {
    // The inbox treats a malformed cursor as expired.
  }
}
const LATER_HEAD = "fedcba9876543210fedcba9876543210fedcba98";
const PULL = "https://github.com/example-org/example-repo/pull/";
function inboxSnapshot(projectId: ProjectId, taken: number): Page["snapshot"] {
  const { snapshot } = valid<Page>("human-desk/DeskPage/basic", projectId);
  return {
    ...snapshot,
    cursor: `inbox-${taken}`,
    takenAt: new Date(taken).toISOString(),
    projection: {
      ...snapshot.projection,
      id: "inbox",
      schemaId: "urn:factory:human-desk:DeskPage:1",
      provenanceRef: "inbox",
    },
  } as Page["snapshot"];
}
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

function row(projectId: ProjectId, number: number, told: Told, ago: (minutes: number) => string): Row {
  const { title, revision = "1", minutes, status = "running", stage, phase, endReason, pull, waitsFor, waitsOn } = told;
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
      openSteers: { variant: "unknown" },
      spend: { variant: "unknown" },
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
function spendOf(projectId: ProjectId, itemId: string) {
  const amounts = USED[itemId] ?? { agent_seconds: 0, turns: 0, turns_without_tokens: 0 };
  const quantitiesByUnit = Object.entries(amounts).map(([unit, quantity]) => ({
    unit,
    quantity,
    measurementQuality: "reported",
  }));
  return {
    projectId,
    rootItemId: itemId,
    asOfCursor: "9",
    scope: "own",
    includedItemIds: [itemId],
    byItem: [{ itemId, totalsByCurrency: [], quantitiesByUnit }],
    totalsByCurrency: [],
    quantitiesByUnit,
    estimatedComponents: [],
    unavailableComponents: amounts.new_input_tokens === undefined ? [] : [{ itemId, usageId: "use-1" }],
    completeness: "incomplete",
    gaps: ["unavailable_cost"],
    evidenceRefs: [],
  };
}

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

const INDEX = `index ${"a".repeat(40)}..${"b".repeat(40)} 100644`;
/**
 * What a reader has to see through: hidden signs, a byte that is no text, and a file that has no lines. All of them are
 * whole and as Git writes them, for an app lets nobody approve a change that it can't read to the end.
 */
const TRICKY = Buffer.concat([
  Buffer.from(
    [
      "diff --git a/db/2.sql b/db/2.sql",
      INDEX,
      "--- a/db/2.sql",
      "+++ b/db/2.sql",
      "@@ -1,2 +1,4 @@",
      "-select 1;",
      "+drop table audit_old; -- \u202eelbat a ton\u200b",
      `+${"a long line without an end ".repeat(12)}`,
      " <script>alert(1)</script>",
      "+",
    ].join("\n"),
  ),
  Buffer.from([0xff, 0x0a]),
  Buffer.from(
    "diff --git a/logo.png b/logo.png\nindex 489ce0f857e7634a0eb9f328265a3e91fad49f61..8352675d67aed6625ece79af41c27fdb4ee2e867 100644\nGIT binary patch\nliteral 3\nKcmZQzWC8#H2LJ>B\n\nliteral 3\nKcmd1LNdW)?i~&FZ\n\n",
  ),
]);
/** More lines than a page shows. */
const LONG = Buffer.from(
  `diff --git a/names.txt b/names.txt\n${INDEX}\n--- a/names.txt\n+++ b/names.txt\n@@ -0,0 +1,5997 @@\n${Array.from({ length: 5_997 }, (_, index) => `+name ${index + 1}\n`).join("")}`,
);
const REPLACED = Buffer.from(
  `diff --git a/db/2.sql b/db/2.sql\n${INDEX}\n--- a/db/2.sql\n+++ b/db/2.sql\n@@ -1 +1 @@\n-select 1;\n+drop table invoices;\n`,
);
const changeOf = (number: number, scenario: string) =>
  number !== 2 ? LONG : scenario === "changed" ? REPLACED : TRICKY;
/** The words of a real card, at a real card's length. The two changes differ only in what they are about. */
function wouldOf(number: number, change: Uint8Array, critical: boolean, head: string): string {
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
    `  ${head.slice(0, 12)} ${JSON.stringify(`${title}\n\nThe reader gives back the place instead of throwing.\n`)}`,
    `Files changed: ${files.length}`,
    ...files.map((file) => `  modified "${file}"${file?.endsWith(".png") ? " (binary)" : " +6 -2"}`),
    "People outside the project may see this change. Repository workflows and integrations may run.",
    "Do these steps, each at most once:",
    `1. Push commit ${head} to the branch "factory/ex-${number}" of example-org/example-repo.`,
    '2. Open a pull request into "main".',
    `3. Merge it into "main" at ${"0".repeat(39)}1 (method: squash).`,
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

function viewOf(
  projectId: ProjectId,
  { number, hits }: Asked,
  scenario: string,
  decision?: "approved" | "denied",
): Approval {
  const {
    voidCause: _,
    previousApprovalId: _previous,
    successorApprovalId: _next,
    ...view
  } = valid<Approval>("human-desk/ApprovalView/replacement", projectId);
  const [diff] = view.bundle.items;
  if (!diff) throw new Error("The approval fixture names no evidence");
  const bytes = changeOf(number, scenario);
  const mark = {
    variant: "other",
    digest: digest({ hits }),
    ref: { ...diff.ref, kind: "critical_mark", id: "mark-1" },
  } as const;
  const bundle = {
    ...view.bundle,
    items: [{ ...diff, digest: digestBytes(bytes) }, ...view.bundle.items.slice(1), mark],
  };
  const replaced = number === 2 && scenario === "changed";
  const steps = replaced
    ? view.scope.steps.map(({ stepScopeDigest: _, ...step }) => {
        const updated = {
          ...step,
          artifactRevision: LATER_HEAD,
          conditions: step.conditions.map((condition) =>
            condition.variant === "ci_green" ? { ...condition, parameters: { head: LATER_HEAD } } : condition,
          ),
        };
        return { ...updated, stepScopeDigest: stepScopeDigest(updated) };
      })
    : view.scope.steps;
  const { scopeDigest: _digest, ...scope } = {
    ...view.scope,
    approvalId: `appr-${number}` as Approval["scope"]["approvalId"],
    evidenceDigest: digest(JSON.parse(JSON.stringify(bundle))),
    policyRevision: `pol-${number}${scenario === "other-rules" ? "-other" : ""}`,
    steps,
  };
  const scopeDigest = approvalScopeDigest(scope);
  const state = decision ?? "pending";
  return {
    ...view,
    entryId: scope.approvalId,
    revision: decision ? "rev-4" : replaced || scenario === "other-rules" ? "rev-3" : view.revision,
    state,
    disclosureScopeRef: projectId,
    ...(state === "approved" && { withdrawal: { eligible: true, startedSteps: [] } }),
    title: `Merge the change for EX-${number} into main`,
    consequences: {
      ...view.consequences,
      approve: wouldOf(number, bytes, hits.length > 0, steps[0]?.artifactRevision ?? ""),
    },
    actions:
      scenario === "undecidable" || state !== "pending"
        ? []
        : (["SubmitApprovalDecision", "IssueApprovalChallenge"] as const).map((operationId) => ({
            operationId,
            targetId: scope.approvalId,
            expectedDigest: scopeDigest,
            stepUpRequired: true,
          })),
    scope: { ...scope, scopeDigest },
    bundle,
  } as Approval;
}

type Answer = (scenario: string, input: { readonly refresh?: string }) => unknown;

/** The scenarios with one open item, and which it is. */
const ONE_OPEN: Readonly<Record<string, number>> = { "one-open": 0, "one-stopped": 1, "one-stopping": 1 };
const ENDED: readonly string[] = ["closed", "failed", "cancelled"];
/** The scenarios in which every item has ended. */
const NONE_OPEN = ["all-ended", "all-read", "one-waits", "old", "just-failed", "queue-away"];
export const isScenario = (name: string, projects = false) =>
  Object.hasOwn(ONE_OPEN, name) ||
  Object.hasOwn(OF_THE_SECOND, name) ||
  NONE_OPEN.includes(name) ||
  ["usual", "empty", "revoked", "no-work-list", "no-inbox"].includes(name) ||
  (projects && ["no-project-list", "down-on-resume", "ready-on-resume"].includes(name)) ||
  ["changed", "other-rules", "decided", "decided-unread", "undecidable", "no-change", "other-change"].includes(name) ||
  ["no-tracker", "no-tickets", "sixty", "first-question", "tracker-failed"].includes(name);

export interface Router {
  OperationProblem: Problem;
  startHttp(
    options: {
      host: string;
      port: number;
      clientAuth: (credential: string) => ClientAuth<ClientPrincipal>;
      visibleProjects: () => readonly { projectId: ProjectId; name: string; archived?: boolean }[];
    },
    bindings: readonly Binding[],
  ): Promise<Server>;
}

/** Each world owns its clock, receipts and projects. */
export function standIn(
  OperationProblem: Problem,
  {
    now = Date.now,
    queue = queueAnswers(now),
    scenario: initial = "usual",
    projects: installation,
  }: {
    now?: () => number;
    queue?: Answer;
    scenario?: string;
    /** Serves a second project and the calls for all of them, except those named in `without`. */
    projects?: { nameOf: (repository: string) => string | undefined; without: readonly string[] };
  } = {},
) {
  // Clients accept only UUIDs in a list of projects. Without one the ID stays as others have it written down.
  const first = installation ? SHOP : PROJECT;
  let scenario = initial;
  let started = now();
  const ago = (minutes: number) => {
    started = Math.min(now(), started);
    return new Date(started - minutes * 60_000 - 5_000).toISOString();
  };
  const options = {
    host: "127.0.0.1",
    port: 0,
    clientAuth: (credential: string): ClientAuth<ClientPrincipal> => ({
      async authenticate() {
        if (scenario !== "revoked") {
          const owner = principal("alice");
          if (credential === "synthetic-alice") return { ok: true, value: owner };
          if (credential === "synthetic-phone" && owner.verifiedOwnerChannel)
            return {
              ok: true,
              value: { ...owner, sessionId: "session-phone", clientId: "client-phone", channel: "ios" },
            };
        }
        return { ok: false, error: "unauthenticated" };
      },
    }),
    visibleProjects: () => projects?.served() ?? [{ projectId: first, name: "one" }],
  };
  const receipts = commandReceipts();
  const approvals = approvalCommands(
    now,
    (id, decision) => {
      const found = ASKED.find(({ number }) => `appr-${number}` === id);
      if (!found || ["empty", "all-ended", "stopped", "one-stopped"].includes(scenario)) return;
      const decided = found.number === 2 && scenario.startsWith("decided");
      return viewOf(first, found, scenario, decision ?? (decided ? "approved" : undefined));
    },
    OperationProblem,
    receipts,
  );
  const rows = () =>
    scenario === "empty"
      ? []
      : ITEMS.map((told, index) =>
          row(first, index + 1, { ...told, ...(index === 1 ? OF_THE_SECOND[scenario] : undefined) }, ago),
        ).filter(
          (_, index) =>
            index >= 9 || index === ONE_OPEN[scenario] || !(scenario in ONE_OPEN || NONE_OPEN.includes(scenario)),
        );
  const olderRows = () =>
    ["usual", "all-ended"].includes(scenario)
      ? Array.from({ length: 23 }, (_, index) =>
          row(first, 13 + index, { status: "closed", minutes: 10_000 + index }, ago),
        )
      : [];
  const item = (id?: string) => [...rows(), ...olderRows()].find(({ status }) => status.itemId === id);
  const projects =
    installation &&
    projectCommands(
      now,
      receipts,
      OperationProblem,
      installation.nameOf,
      (id) => (id === first ? rows().find(({ status }) => !ENDED.includes(status.status))?.ticket?.key : undefined),
      () => (scenario === "down-on-resume" ? "down" : scenario === "ready-on-resume" ? "ready" : "starting"),
      !installation.without.includes(LIFECYCLE),
    );
  const bindings: Binding[] = [
    [
      "GetTicketQueue",
      (_caller, input) => {
        const answer = queue(scenario, input as { refresh?: string });
        return installation ? { ...(answer as object), projectId: first } : answer;
      },
    ],
    ["GetWorkStatus", (_caller, _input, { id }) => item(id)?.status],
    ["GetWorkReason", (_caller, _input, { id }) => item(id)?.reason],
    ["GetWorkProgress", (_caller, _input, { id }) => item(id)?.progress],
    [
      "GetWorkReview",
      (_caller, _input, { id }) => {
        const work = item(id)?.status;
        if (work) return { projectId: work.projectId, itemId: work.itemId, review: { variant: "none" } };
      },
    ],
    [
      "ListWork",
      (_caller, input) => {
        if (scenario === "no-work-list") throw new Error("The list of work is away");
        const { limit = 25, cursor } = input as WorkListInput;
        const sorted = [...rows(), ...olderRows()].sort(
          (a, b) => b.startedAt.localeCompare(a.startedAt) || b.status.itemId.localeCompare(a.status.itemId),
        );
        const after = sorted.findIndex(({ status }) => cursorOf(status.itemId) === cursor);
        if (cursor !== undefined && after < 0) throw new OperationProblem("invalid_request");
        const items = sorted.slice(after + 1, after + 1 + limit);
        const last = items.at(-1);
        return {
          projectId: first,
          items,
          ...(last && after + 1 + limit < sorted.length && { next: cursorOf(last.status.itemId) }),
        };
      },
    ],
    [
      "GetInbox",
      (_caller, input): Page => {
        if (scenario === "no-inbox") throw new Error("The inbox is away");
        const { state = "open", limit = 25, cursor, snapshotId } = input as InboxInput;
        const after = cursor === undefined ? undefined : inboxCursor(cursor);
        if (snapshotId !== undefined || (cursor !== undefined && !after)) throw new OperationProblem("cursor_expired");
        const entries = ASKED.flatMap<Page["entries"][number]>(({ number }) => {
          const shown = approvals.card(`appr-${number}`);
          if (!shown || (state === "open" && shown.state !== "pending")) return [];
          const { projectId, entryId, revision, labels, provenanceRef, disclosureScopeRef } = shown;
          const createdAt = ago(number === 2 ? 20 : 45);
          const itemId = `item-${number}` as Row["status"]["itemId"];
          return {
            projectId,
            entryId,
            revision,
            createdAt,
            updatedAt: approvals.changedAt(entryId) ?? createdAt,
            actor: shown.scope.actorRef,
            correlationId: shown.assessmentRef ?? entryId,
            thread: { itemId },
            links: [{ operationId: "GetApproval", targetId: entryId, itemId }],
            delivery: [],
            actions: shown.actions,
            body: {
              schemaId: "urn:factory:human-desk:DeskBody:1",
              value: { variant: "inline", data: { variant: "approval", view: shown } },
              labels,
              provenanceRef,
              disclosureScopeRef,
            },
          };
        }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.entryId.localeCompare(a.entryId));
        const remaining = after
          ? entries.filter(({ updatedAt, entryId }) => {
              const time = Date.parse(updatedAt);
              return time < after[0] || (time === after[0] && entryId < after[1]);
            })
          : entries;
        const page = remaining.slice(0, limit);
        const last = page.at(-1);
        return {
          snapshot: inboxSnapshot(first, now()),
          entries: page,
          ...(last &&
            (remaining.length > limit || (scenario === "decided-unread" && state === "open")) && {
              next: cursorOf(JSON.stringify([Date.parse(last.updatedAt), last.entryId])),
            }),
        };
      },
    ],
    [
      "GetApprovalMark",
      (_caller, _input, { id }) => {
        const found = ASKED.find(({ number }) => `appr-${number}` === id);
        const card = approvals.card(id);
        if (!found || !card) return;
        const { hits } = found;
        const { scopeDigest } = card.scope;
        const state = hits.length ? "critical" : "not_critical";
        return { projectId: first, approvalId: id, scopeDigest, state, mark: { hits } };
      },
    ],
    [
      "GetSpend",
      (_caller, input, { id = "" }) => {
        if (!validateItemId(id)) return;
        if ((input as { scope: string }).scope !== "own") throw new OperationProblem("invalid_request");
        if (scenario === "next-step") throw new Error("The usage is away");
        if (item(id)) return spendOf(first, id);
      },
    ],
    ["GetApproval", (_caller, _input, { id }) => approvals.card(id)],
    [
      "GetEntryEvidence",
      (_caller, _input, { entryId, id }) => {
        const found = ASKED.find(({ number }) => `appr-${number}` === entryId);
        const card = approvals.card(entryId);
        const member = card?.bundle.items.find(({ variant, ref }) => variant === "diff" && ref.id === id);
        if (!found || !card || !member) return;
        if (scenario === "no-change") throw new Error("The change is away");
        const { labels, provenanceRef, projectId } = member.ref;
        const bytes = scenario === "other-change" ? Buffer.from("+something else\n") : changeOf(found.number, scenario);
        return {
          projectId,
          entryId,
          memberId: id,
          mediaType: "text/x-diff",
          byteCount: bytes.length,
          digest: member.digest,
          bytes: bytes.toString("base64"),
          labels,
          provenanceRef,
          disclosureScopeRef: projectId,
        };
      },
    ],
    ...approvals.bindings,
  ];
  /** What another project answers. The second has one item under an ID that the first uses too. */
  const elsewhere = (name: string, projectId: ProjectId, { id }: Readonly<Record<string, string>>) => {
    const told = { title: "Correct the opening hours", minutes: 60, status: "closed", pull: 7 } as const;
    const { ticket, ...item } = row(projectId, 1, told, ago);
    const items = projectId === DOCS ? [{ ...item, ticket: { ...ticket, key: "DOC-1" } }] : [];
    const found = items.find(({ status }) => status.itemId === id);
    switch (name) {
      case "GetTicketQueue":
        return { projectId, asking: false };
      case "ListWork":
        return { projectId, items };
      case "GetInbox":
        return { snapshot: inboxSnapshot(projectId, now()), entries: [] };
      case "GetWorkStatus":
        return found?.status;
      case "GetWorkReason":
        return found?.reason;
      case "GetWorkProgress":
        return found?.progress;
      case "GetWorkReview":
        return found && { projectId, itemId: found.status.itemId, review: { variant: "none" } };
      case "GetSpend":
        return found && spendOf(projectId, found.status.itemId);
    }
  };
  const inFirst: Binding[] = bindings.map(([name, answer]) => [
    name,
    (caller, input, params, stepUp) => {
      const { projectId } = params;
      if (projectId === first) return answer(caller, input, params, stepUp);
      const other = projects?.served().find((served) => served.projectId === projectId);
      if (!other) throw new OperationProblem("access_denied");
      return name === "GetCommand" ? answer(caller, input, params, stepUp) : elsewhere(name, other.projectId, params);
    },
  ]);
  const ofInstallation = (projects?.bindings ?? [])
    .filter(([name]) => !installation?.without.includes(name))
    .map(
      ([name, answer]): Binding => [
        name,
        (...call) => {
          if (name === "ListInstanceProjects" && scenario === "no-project-list") throw new Error("The list is away");
          return answer(...call);
        },
      ],
    );
  return {
    options,
    bindings: [...inFirst, ...ofInstallation],
    setScenario(next: string) {
      scenario = next;
    },
    dropReplyFor(id: string) {
      receipts.lostReplies.add(id);
    },
    projects,
  };
}

export async function startStandIn({ startHttp, OperationProblem }: Router, settings?: Parameters<typeof standIn>[1]) {
  const { options, bindings, ...world } = standIn(OperationProblem, settings);
  const server = await startHttp(options, bindings);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a loopback listener");
  return { server, baseUrl: `http://127.0.0.1:${address.port}`, ...world };
}
