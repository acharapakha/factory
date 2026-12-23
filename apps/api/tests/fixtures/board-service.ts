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
  readonly minutes?: number;
  readonly status?: Row["status"]["status"];
  readonly stage?: string;
  readonly phase?: string;
  readonly endReason?: string;
  readonly pull?: number;
  readonly waitsFor?: Row["progress"]["waitsFor"];
}

function row(number: number, told: Told): Row {
  const { title, minutes, status = "running", stage, phase, endReason, pull, waitsFor } = told;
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
      ...(status !== "unknown" && { revision: "1" }),
      status,
      ...(minutes !== undefined && { lastTransitionAt: ago(minutes) }),
      ...(stage !== undefined && { stage: { stageId: stage, traversalSeq: 1, state: "unknown" } }),
      tasks: run ? { variant: "known", items: [run], omitted: 0 } : { variant: "unknown" },
      openSteers,
      spend,
    } as Row["status"],
    reason: { ...common, ...(endReason !== undefined && { endReason }) },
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
  },
  { title: "<img src=x onerror=alert(1)>", minutes: 1, waitsFor: { kind: "run_slot" }, stage: "implement" },
  { title: "Start the nightly report earlier", minutes: 900, status: "received" },
  { status: "unknown" },
  { title: "Fix the typo in the welcome mail", minutes: 1500, status: "closed", pull: 38 },
  { title: "Move the settings page", minutes: 2900, status: "failed", endReason: "ci_failed", pull: 37 },
  { title: "Try another font", minutes: 9000, status: "cancelled" },
];

interface Asked {
  readonly number: number;
  readonly hits: readonly JsonValue[];
}
const DATA_LOSS = {
  rule: "stored_data",
  reason: "A revert does not bring the data back.",
  subjects: ["db/2.sql"],
  subjectCount: 1,
};
const ASKED: readonly Asked[] = [
  { number: 2, hits: [DATA_LOSS] },
  { number: 3, hits: [] },
];

function viewOf({ number, hits }: Asked): Approval {
  const { voidCause: _, successorApprovalId: _next, ...view } = valid<Approval>("human-desk/ApprovalView/replacement");
  const [diff] = view.bundle.items;
  if (!diff) throw new Error("The approval fixture names no evidence");
  const { scopeDigest: _digest, ...scope } = { ...view.scope, policyRevision: `pol-${number}` };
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
    actions: [],
    scope: { ...scope, approvalId: `appr-${number}`, scopeDigest: approvalScopeDigest(scope) },
    bundle: { ...view.bundle, items: [...view.bundle.items, mark] },
  } as Approval;
}

type Answer = (scenario: string, input: { readonly refresh?: string }) => unknown;
/** A project without a tracker. */
const noQueue: Answer = () => ({ projectId: "proj-1", asking: false });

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
        return {
          projectId: "proj-1",
          items:
            scenario === "empty"
              ? []
              : ITEMS.map((told, index) => row(index + 1, told)).filter(
                  (_, index) => index >= 9 || (scenario === "one-open" ? index === 0 : !NONE_OPEN.includes(scenario)),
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
        const entries = (["empty", "all-ended"].includes(scenario) ? [] : ASKED).map((each) => {
          const shown = viewOf(each);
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
        return { ...rest, entries };
      },
    ],
    [
      "GetApprovalMark",
      (_caller, _input, { id }) => {
        const found = ASKED.find(({ number }) => `appr-${number}` === id);
        if (!found) return undefined;
        const { hits } = found;
        const { scopeDigest } = viewOf(found).scope;
        const state = hits.length ? "critical" : "not_critical";
        return { projectId: "proj-1", approvalId: id, scopeDigest, state, mark: { hits } };
      },
    ],
  ];
  return { options, bindings };
}
