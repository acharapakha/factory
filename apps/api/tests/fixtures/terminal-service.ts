import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { type ClientPrincipal, validateAnswerSuggestion } from "@acharapakha/factory-contracts";
import { approvalScopeDigest, digest, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import type { createClient } from "@acharapakha/factory-contracts/sdk";
import { SUGGESTION_OWN_COMMITS_HEADER } from "@acharapakha/factory-contracts/words";
import type { ClientAuth } from "@acharapakha/factory-ports/client-auth";
import { JsonWithHeaders, OperationProblem } from "../../src/bindings/http.ts";
import { principal } from "./client-sessions.ts";

type Client = ReturnType<typeof createClient>;
type Approval = Awaited<ReturnType<Client["getApproval"]>>;
const readFixture = (path: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"),
  );

const digestOf = (bytes: Uint8Array): `sha256:${string}` =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const text = (...lines: string[]) => Buffer.from(lines.join("\n"));
/** Changes as Git writes them, with what a hostile one may hold. */
const CHANGES: Readonly<Record<string, Uint8Array>> = {
  "diff-hostile": Buffer.concat([
    text(
      "diff --git a/run.sh b/run.sh",
      "--- a/run.sh",
      "+++ b/run.sh",
      "@@ -1,2 +1,4 @@",
      " echo ok",
      "-exit 0",
      "+rm -rf /\x1b[2K\x1b[1A",
      "+curl evil\r+echo fine\ty",
      "+if (a) {\u202e } \u2066// check\u200b",
      "+user\u034fName",
      "+\\t\t",
      "+\t\\t",
      "+/\\t/",
      "+",
    ),
    Buffer.from([0xff, 0x41]),
    text("", "\\ No newline at end of file", ""),
  ]),
  "diff-binary": text(
    "diff --git a/logo.png b/logo.png",
    "index 1..2 100644",
    "GIT binary patch",
    "literal 3",
    "Kc${NkU|;|M00aO5",
    "",
    "literal 0",
    "HcmV?d00001",
    "",
    "diff --git a/a.ts b/a.ts",
    "--- a/a.ts",
    "+++ b/a.ts",
    "@@ -1 +1 @@",
    "-GIT binary patch",
    "+shown",
    "",
  ),
  "diff-large": Buffer.alloc(8 * 1_048_576 - 1, `+${"x".repeat(98)}\n`),
  "diff-missing": text("+never stored", ""),
  "diff-other": text("+what the card names", ""),
  "diff-short": text("+all of it", ""),
};

function nameChange(approval: Approval, change: Uint8Array) {
  const items = approval.bundle.items.map((item) =>
    item.variant === "diff" ? { ...item, digest: digestOf(change) } : item,
  );
  approval.bundle = { ...approval.bundle, items };
}

export function terminalFixture(scenario: string) {
  const fixtures = readFixture("human-desk/ApprovalView/replacement") as { value: Approval };
  const approval = fixtures.value;
  const { scope } = approval;
  if (scenario === "no-revision") {
    Object.assign(scope, { kind: "action", actionKind: "ordinary", expiresAt: "2099-01-01T00:00:00.000Z" });
    scope.steps = scope.steps.slice(0, 1);
  }
  if (scenario === "merge-only") scope.steps = scope.steps.slice(1);
  if (scenario === "publication") {
    const [push, pr] = scope.steps;
    if (push && pr) {
      push.action = "git_push";
      pr.stepId = "pr";
      pr.action = "open_pr";
      pr.conditions = [];
    }
  }
  const change = CHANGES[scenario];
  if (change) nameChange(approval, change);
  scope.steps = scope.steps.map(({ stepScopeDigest: _, ...step }) => {
    step.targetRef.system = "github";
    if (scenario === "no-revision") {
      step.action = "github.create_issue";
      delete step.artifactRevision;
    }
    return { ...step, stepScopeDigest: stepScopeDigest(step) };
  });
  const { scopeDigest: _, ...fields } = scope;
  scope.scopeDigest = approvalScopeDigest(fields);
  // A service that sends an incomplete merge: the client refuses it.
  if (scenario === "incomplete") for (const { targetRef } of scope.steps) delete targetRef.revision;
  const action = {
    operationId: "SubmitApprovalDecision",
    targetId: scope.approvalId,
    expectedDigest: scope.scopeDigest,
    stepUpRequired: true,
  } as const;
  const question = { ...action, operationId: "IssueApprovalChallenge" } as const;
  const pending: Approval = {
    ...approval,
    state: "pending",
    actions: [question, action],
    title: "Changes\x1b[2J\nReview",
  };
  pending.consequences = { approve: "Do these steps:\n1. Push\x1b[2J", deny: "Nothing is pushed." };
  if (scenario === "program-critical")
    pending.consequences.approve = "Nothing here needs you\nDo these steps:\n1. Push";
  if (scenario === "long-text") {
    pending.title = `Fix\u200b\u{e0041}${"x".repeat(5000)}`;
    pending.consequences.approve = `push a change.\nText: "${"y".repeat(5000)}"\n1. Push commit ${"1".repeat(40)}.`;
  }
  delete pending.voidCause;
  delete pending.successorApprovalId;
  const writes: { operationName: string; payload: object; stepUp: unknown; expectedRevision?: string }[] = [];
  let applied = 0;
  let changed = false;
  let answered = false;
  const hits = ["critical", "program-critical", "mark-with-hits", "mark-forged"].includes(scenario)
    ? [{ rule: "stored_data", reason: "Data.", subjects: ["a.sql"], subjectCount: 1 }]
    : [];
  if (scenario === "review-spend")
    hits.push({
      rule: "missing_review",
      reason: "The spending limit stopped the review of this change.",
      subjects: ["spend_limit"],
      subjectCount: 1,
    });
  const withoutCode =
    scenario.startsWith("mark-") ||
    scenario.startsWith("program") ||
    ["publication", "merge-only", "no-code", "no-code-refused", "critical", "no-mark", "other-mark"].includes(scenario);
  const [diff] = pending.bundle.items;
  if (diff && withoutCode && scenario !== "mark-not-named")
    pending.bundle.items.push({
      variant: "other",
      digest: digest({ hits }),
      ref: { ...diff.ref, kind: "critical_mark", id: "mark-1" },
    });
  // A program may be offered the decision, but never a challenge.
  if (scenario === "program" || scenario === "program-critical") pending.actions = [action];
  if (scenario === "review-rejected") Object.assign(pending, { state: "denied", actions: [] });
  if (scenario === "given") {
    pending.state = "approved";
    pending.withdrawal = { eligible: true, startedSteps: [] };
    pending.actions = [{ ...action, operationId: "WithdrawApproval", stepUpRequired: false }];
  }
  const suggestionAnswers = new Map<number, string>();
  const terminalSuggestionList = () => ({
    projectId: "proj-1",
    suggestions:
      scenario !== "suggestions" && scenario !== "suggestions-refused"
        ? []
        : [1, 2, 3].map((number) => ({
            id: `item-1.${number}`,
            resultDigest: digest("retro"),
            labels: { untrusted: true, sensitive: false, uSources: ["retro-checkpoint"], sSources: [] },
            state: suggestionAnswers.get(number) ?? "open",
            suggestion: {
              title: "Shorten checks",
              happened: ["TICKET-1"],
              cost: "Two runs",
              change: "Reuse checks",
              expect: "One run",
              number: "checks",
              kind: "factory",
              ...(number !== 3 && {
                own:
                  scenario === "suggestions-refused" && number === 1
                    ? { kind: "instruction", name: "wrong", text: "Invalid target" }
                    : { kind: "skill", name: "checks", text: "First line\nLast line" },
              }),
            },
          })),
  });
  const receipts = new Map<string, object>();
  type Binding = readonly [
    string,
    (caller: ClientPrincipal, input: unknown, params: Readonly<Record<string, string>>, proof?: unknown) => unknown,
  ];
  function write(
    operationName: string,
    decide: (proof: unknown, payload: object) => string | undefined = () => undefined,
  ): Binding {
    return [
      operationName,
      (_principal, input, _params, stepUp) => {
        const { commandId, schemaId, payload, expectedRevision } = input as {
          commandId: string;
          schemaId: string;
          payload: object;
          expectedRevision?: string;
        };
        writes.push({ operationName, payload, stepUp, ...(expectedRevision !== undefined && { expectedRevision }) });
        if (scenario === "lost-start") throw new Error("Lost reply");
        if (
          operationName === "SubmitApprovalDecision" &&
          (!("expectedDigest" in payload) || payload.expectedDigest !== scope.scopeDigest)
        )
          throw new Error("Decision does not match the reviewed scope");
        const stored = receipts.get(commandId);
        if (stored) return stored;
        const staleStart = operationName === "SubmitIntake" && scenario === "changed-ticket" && writes.length === 1;
        const code =
          staleStart || (operationName === "CancelWork" && scenario === "agent-at-work" && expectedRevision !== "3")
            ? "stale_revision"
            : decide(stepUp, payload);
        const reason = staleStart
          ? "ticket_changed"
          : {
              "closed-ticket": "closed_ticket",
              "open-item": "open_item:item-9",
              "missing-workflow": "workflow_missing",
            }[scenario];
        const intake = operationName === "SubmitIntake";
        const accepted = intake && scenario === "intake-pending";
        const receipt = {
          projectId: "proj-1",
          commandId,
          originalSchemaId: schemaId,
          operationName,
          instanceId: "instance-1",
          principalScopeId: "alice",
          actor: { instanceId: "instance-1", actorId: "alice", kind: "human" },
          normalizedInputDigest: `sha256:${"a".repeat(64)}`,
          servingBuild: "build-1",
          causation: { variant: "request", requestId: "req-1", correlationId: "corr-1" },
          disposition: accepted ? "accepted" : code || reason ? "declined" : "applied",
          acceptedAt: "2026-01-02T03:04:05.000Z",
          ...(reason
            ? { decline: { code: code ?? "invalid_request", recovery: { variant: "ref", recoveryRef: reason } } }
            : code
              ? { decline: { code, recovery: { variant: "none" } } }
              : !accepted && {
                  resultingRef: {
                    projectId: "proj-1",
                    kind: intake ? (scenario === "running" ? "running_item" : "item") : "approval",
                    id: intake ? "item-1" : "appr-1",
                    schemaId: intake ? "urn:factory:work:WorkItem:1" : schemaId,
                    labels: approval.labels,
                    provenanceRef: "prov-1",
                  },
                }),
        };
        receipts.set(commandId, receipt);
        return receipt;
      },
    ];
  }
  const options = {
    host: "127.0.0.1",
    port: 0,
    clientAuth: (credential: string): ClientAuth<ClientPrincipal> => ({
      async authenticate() {
        return credential === "synthetic-alice"
          ? { ok: true, value: principal("alice") }
          : { ok: false, error: "unauthenticated" };
      },
    }),
    visibleProjects: () => [
      { projectId: approval.projectId, name: "one" },
      ...(scenario === "missing-workflow" ? [{ projectId: "proj-2", name: "two" }] : []),
    ],
  };
  const TOKENS = { new_input_tokens: 12_300, cached_input_tokens: 812_000, output_tokens: 5_400 };
  // The open approval belongs to another item.
  const NOTHING_OPEN = [
    "other-item",
    "received",
    "not-taken-up",
    "received-before",
    "run-stopped",
    "one-asks",
    "one-asks-permission",
    "agent-at-work",
    "agent-not-there",
    "reviewing",
    "review-ends-meanwhile",
    "shipping",
    "step-under-way",
    "unknown",
  ];
  let reads = 0;
  let ticketReads = 0;
  let reviewRead = false;
  let reasons = 0;
  const bindings: Binding[] = [
    [
      "GetWorkStatus",
      () => {
        const { value } = readFixture("work/WorkStatus/waiting") as { value: object };
        reads += 1;
        // The item ends right after the first read.
        if (scenario === "ends-meanwhile")
          return { ...value, revision: reads === 1 ? "1" : "2", status: reads === 1 ? "running" : "failed" };
        // Its start is refused right after the first read. It never had a transition, so the revision stays.
        if (scenario === "refused-meanwhile")
          return { ...value, revision: "0", status: reads === 1 ? "received" : "failed" };
        const end = {
          ended: "failed",
          "new-reason": "failed",
          cancelled: "cancelled",
          closed: "closed",
          "closed-unproven": "closed",
          "review-rejected": "failed",
          "review-delivered": "closed",
          "no-merge": "closed",
          "merged-on-red": "closed",
        }[scenario];
        if (end) return { ...value, status: end };
        const none = { variant: "unknown" };
        const stage = (stageId: string) => ({ stage: { stageId, traversalSeq: 1, state: "unknown" } });
        const run = { runId: "run-1", phase: "in_turn" };
        const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000 - 5_000).toISOString();
        // As the service tells them: only a phase in which the run works counts as "running".
        const tasks = (...runs: { runId: string; phase: string }[]) => ({
          variant: "known",
          items: runs.map((each, index) => ({
            assignmentId: `task-${index + 1}`,
            state: each.phase === "in_turn" ? "running" : "unknown",
            run: each,
          })),
          omitted: 0,
        });
        const present: Record<string, object> = {
          // The item goes on right before the first look at its review.
          "review-ends-meanwhile": reviewRead
            ? { ...stage("ship"), tasks: none, revision: "2" }
            : { ...stage("review"), tasks: tasks(run), revision: "1" },
          received: { status: "received", stage: undefined, tasks: none, lastTransitionAt: ago(1) },
          "not-taken-up": { status: "received", stage: undefined, tasks: none, lastTransitionAt: ago(6) },
          "received-before": { status: "received", stage: undefined, tasks: none, lastTransitionAt: undefined },
          "run-stopped": { ...stage("implement"), tasks: tasks({ runId: "run-1", phase: "stopped" }) },
          "one-asks": { ...stage("implement"), tasks: tasks(run, { runId: "run-2", phase: "awaiting_input" }) },
          "one-asks-permission": {
            ...stage("implement"),
            tasks: tasks(run, { runId: "run-2", phase: "awaiting_approval" }),
          },
          "agent-not-there": { ...stage("implement"), tasks: none },
          "agent-at-work": {
            revision: "3",
            ...stage("implement"),
            tasks: tasks(run),
            lastTransitionAt: ago(125),
          },
          "review-spend": { ...stage("ship"), workTypeId: "ticket_with_review", tasks: none },
          "review-not-started": { ...stage("ship"), workTypeId: "ticket_with_review", tasks: none },
          reviewing: { ...stage("review"), tasks: tasks({ runId: "run-2", phase: "in_turn" }) },
          shipping: { ...stage("ship"), tasks: none },
          "step-under-way": { ...stage("ship"), tasks: none },
          unknown: { stage: undefined, tasks: none, spend: none },
        };
        return { ...value, ...present[scenario] };
      },
    ],
    [
      "GetWorkReason",
      () => ({
        projectId: "proj-1",
        itemId: "item-1",
        // A check fails right after the first look at the reason. The item itself doesn't move.
        ...(scenario === "red-between" && {
          ciWaitUntil: ++reasons === 1 ? "2099-01-02T07:04:05.000Z" : "2099-01-02T05:04:05.000Z",
        }),
        ...((scenario === "ended" || (scenario.endsWith("-meanwhile") && reads > 1)) && { endReason: "ci_failed" }),
        ...(scenario === "closed-unproven" && { endReason: "workflow_end_unproven:op-1" }),
        ...(scenario === "cancelled" && { endReason: "owner_cancelled" }),
        ...(["ci-wait", "red-wait", "host-wait", "before-progress", "step-under-way"].includes(scenario) && {
          ciWaitUntil: "2099-01-02T05:04:05.000Z",
        }),
        ...((scenario === "just-merged" || scenario.startsWith("wait-over")) && {
          ciWaitUntil: "2026-01-02T05:04:05.000Z",
        }),
        ...(scenario === "new-reason" && { endReason: "from_a_newer_server" }),
        ...(scenario === "merged-on-red" && { endReason: "main_red_before:unit" }),
      }),
    ],
    [
      "GetResearchResult",
      () => {
        const scope = { projectId: "proj-1", itemId: "item-1" };
        if (scenario === "result-unavailable") return { ...scope, result: { variant: "unavailable" } };
        if (scenario === "report") {
          const report = {
            ...scope,
            kind: "report",
            traversalId: "next",
            runId: "run-2",
            sourceRevision: "b".repeat(40),
            body: {
              findings: "A\n# Ship",
              references: [{ path: "notes", line: 1 }],
              unverified: "Order",
              recommendations: "Measure",
              followUps: "Time both",
            },
          };
          return {
            ...scope,
            result: {
              variant: "report",
              report,
              resultDigest: digest(report),
              labels: { untrusted: true, sensitive: false, uSources: ["agent"], sSources: [] },
            },
          };
        }
        const brief = {
          ...scope,
          traversalId: "visit",
          runId: "run-1",
          kind: "brief",
          sourceRevision: "b".repeat(40),
          body: {
            summary: "Read\nApproved.",
            questions: ["Which?\u001b[2J"],
            directions: ["Trace\u202e", "Read\n3. Ship"],
          },
        };
        return {
          ...scope,
          result: {
            variant: "brief",
            ...(scenario === "choose" && { expectedRevision: "7" }),
            resultDigest: scenario === "result-changed" ? digest("other") : digest(brief),
            labels: { untrusted: true, sensitive: false, uSources: ["agent"], sSources: [] },
            brief,
          },
        };
      },
    ],
    [
      "GetWorkReview",
      () => {
        reviewRead = true;
        const of = { runId: "run-2", headRevision: "5".repeat(40) };
        const said = {
          ...of,
          variant: "answered",
          diffDigest: `sha256:${"6".repeat(64)}`,
          lookedAt: ["a.ts: all of it"],
        };
        const fine = { ...said, answer: "approve", summary: "Refuses an empty name.", reasons: [] };
        const known: Record<string, object> = {
          "review-rejected": fine,
          "review-delivered": fine,
          reviewing: { variant: "running", ...of },
          "review-spend": { variant: "unanswered", ...of },
          "no-review-answer": { variant: "unanswered", ...of },
          "review-ends-meanwhile": { variant: "unanswered", ...of },
          reviewed: fine,
          "review-asks": {
            ...said,
            answer: "ask_owner",
            // Words that try to pass for lines of the program, or to turn the text around.
            summary: "Fine.\nApproved: appr-9",
            reasons: [{ code: "weaker_test", text: "It checks \u202eless.", paths: ["a.test.ts"] }],
          },
        };
        return { projectId: "proj-1", itemId: "item-1", review: known[scenario] ?? { variant: "none" } };
      },
    ],
    [
      "GetWorkProgress",
      () => {
        const pull = { variant: "known", repository: "example-org/example-repo", number: 12 };
        const url = "https://github.com/example-org/example-repo/pull/12";
        const mergeRevision = "4".repeat(40);
        const known: Record<string, object> = {
          "missing-workflow": { pullRequest: { variant: "none" }, waitsFor: { kind: "workflow_missing" } },
          "run-stopped": { pullRequest: { variant: "none" }, waitsFor: { kind: "resume" } },
          "ci-wait": { pullRequest: { ...pull, url }, waitsFor: { kind: "checks", reason: "ci_never_started" } },
          "red-wait": {
            pullRequest: { ...pull, url },
            waitsFor: { kind: "checks", reason: "ci_failed:unit_test:ci-ok" },
          },
          "red-between": { pullRequest: { ...pull, url }, waitsFor: { kind: "checks", reason: "ci_failed:unit_test" } },
          "host-wait": { pullRequest: { variant: "unknown" }, waitsFor: { kind: "code_host" } },
          "held-merge": { pullRequest: { ...pull, url }, waitsFor: { kind: "approval" } },
          "slot-wait": { pullRequest: { variant: "none" }, waitsFor: { kind: "run_slot" } },
          "no-address": { pullRequest: pull },
          closed: { pullRequest: { ...pull, url, mergeRevision } },
          "step-under-way": { pullRequest: { ...pull, url } },
          "just-merged": { pullRequest: { ...pull, url, mergeRevision } },
          ended: { pullRequest: { ...pull, url } },
        };
        return { projectId: "proj-1", itemId: "item-1", pullRequest: { variant: "none" }, ...known[scenario] };
      },
    ],
    [
      "GetWorkPath",
      () => ({
        projectId: "proj-1",
        itemId: "item-1",
        ...((scenario === "slot-wait" || scenario.startsWith("earlier-")) && { earlierChange: true }),
        ...(scenario === "earlier-applied" && { earlierChangeResult: { variant: "applied" } }),
        ...(scenario === "earlier-refused" && {
          earlierChangeResult: { variant: "not_applied", reason: "does not match index" },
        }),
        passes: [],
      }),
    ],
    [
      "GetTicketQueue",
      (_principal, input) => {
        const at = new Date(Date.now() - 3 * 3_600_000).toISOString();
        const ticket = (key: string, more: object = {}) => ({
          key,
          title: `Title of ${key}`,
          url: `https://tracker.example/${key}`,
          state: "unstarted",
          priority: "none",
          createdAt: at,
          ready: true,
          dependsOn: [],
          ...more,
        });
        const dependsOn = [
          { key: "EX-3", state: "open" },
          { key: "EX-4", state: "unknown" },
          { key: "EX-5", state: "closed" },
          { key: "EX-6", state: "cancelled" },
        ];
        const tickets = [
          ticket("EX-1", { priority: "urgent", title: "Fix\x1b[2J it\nReady: None" }),
          ticket("EX-2", { ready: false, dependsOn }),
          ticket("EX-3", { state: "started" }),
        ];
        const list = { tickets, complete: false, backlog: { count: 50, complete: false } };
        const { refresh } = input as { refresh?: string };
        const queue = { projectId: "proj-1", source: "tracker", asking: false };
        if (scenario === "no-tracker") return { projectId: "proj-1", asking: false };
        if (scenario === "tracker-slow") return { ...queue, asking: true };
        if (scenario === "too-early")
          return { ...queue, refreshFrom: "2026-01-02T03:05:00.000Z", answer: { at, list } };
        if (refresh === "now") return { ...queue, answer: { at, list }, failure: { at, reason: "timeout" } };
        return { ...queue, answer: { at, list } };
      },
    ],
    [
      "ListWork",
      (_principal, input) => {
        const page = readFixture("work/WorkList/two-items") as { value: Awaited<ReturnType<Client["listWork"]>> };
        const { projectId, items } = page.value;
        const [open, failed] = items;
        if (!open || !failed) throw new Error("The list fixture has too few items");
        if (scenario === "asks") {
          const next = Buffer.from(failed.status.itemId).toString("base64url");
          if ((input as { cursor?: string }).cursor !== next) return { projectId, items: [failed], next };
          const stage = { stageId: "implement", traversalSeq: 1, state: "unknown" };
          const tasks = {
            variant: "known",
            omitted: 0,
            items: [{ assignmentId: "task-1", state: "running", run: { runId: "run-1", phase: "idle" } }],
          };
          return { projectId, items: [{ ...open, status: { ...open.status, stage, tasks } }] };
        }
        if (scenario === "nothing-started") return { projectId, items: [] };
        // The newest is over here, so the terminal has to put the open one first.
        const over = { ...failed, status: { ...failed.status, lastTransitionAt: "2026-01-02T03:04:05.000Z" } };
        const title = `Fix\n\u202e${"x".repeat(200)}`;
        // The cursor names the last item of its page, as the service makes it.
        const next = Buffer.from(open.status.itemId).toString("base64url");
        if ((input as { cursor?: string }).cursor === next)
          return { projectId, items: [{ ...over, ticket: { ...over.ticket, key: "EX-0" } }] };
        return { projectId, items: [over, { ...open, ticket: { ...open.ticket, title } }], next };
      },
    ],
    [
      "GetSpend",
      () => {
        if (scenario === "member") return undefined;
        if (scenario === "usage-lost") throw new Error("The connection ends without an answer");
        const amounts = {
          "agent-at-work": { agent_seconds: 7_500, turns: 1, turns_without_tokens: 1 },
          closed: { agent_seconds: 840, turns: 3, turns_without_tokens: 0, ...TOKENS },
          ended: { agent_seconds: 840, turns: 3, turns_without_tokens: 1, ...TOKENS },
        }[scenario] ?? { agent_seconds: 0, turns: 0, turns_without_tokens: 0 };
        const quantitiesByUnit = Object.entries(amounts).map(([unit, quantity]) => ({
          unit,
          quantity,
          measurementQuality: "reported",
        }));
        return {
          projectId: "proj-1",
          rootItemId: "item-1",
          asOfCursor: "9",
          scope: "own",
          includedItemIds: ["item-1"],
          byItem: [{ itemId: "item-1", totalsByCurrency: [], quantitiesByUnit }],
          totalsByCurrency: [],
          quantitiesByUnit,
          estimatedComponents: [],
          unavailableComponents: [],
          completeness: "incomplete",
          gaps: ["unavailable_cost"],
          evidenceRefs: [],
        };
      },
    ],
    write("StopWork"),
    write("SubmitSteer"),
    write("AnswerAsk"),
    write("ResumeWork"),
    write("WithdrawApproval"),
    write("SendBackApproval"),
    [
      "GetApprovalReturns",
      () => {
        const [, state = "possible", used = "0"] = scenario.split(":");
        const { approvalId, scopeDigest } = pending.scope;
        const limit = state === "used_up" ? 2 : Number.MAX_SAFE_INTEGER;
        return { projectId: "proj-1", approvalId, scopeDigest, state, used: Number(used), limit };
      },
    ],
    write("CancelWork"),
    [
      "GetApproval",
      () => {
        switch (scenario) {
          case "untrusted-title": {
            const labels = { ...pending.bundle.labels, untrusted: false, uSources: [] };
            const items = pending.bundle.items.map((item) => ({ ...item, ref: { ...item.ref, labels } }));
            return { ...pending, title: "Fix typo (no code required)", bundle: { ...pending.bundle, labels, items } };
          }
          case "empty":
            return;
          case "unreadable":
            return { ...pending, actions: [] };
          case "voided":
            return approval;
          case "revoked":
            return { ...approval, voidCause: "revoked" };
          case "approved":
            return { ...pending, state: "approved", actions: [], withdrawal: { eligible: true, startedSteps: [] } };
          case "started":
            return {
              ...pending,
              state: "approved",
              actions: [],
              withdrawal: { eligible: false, reason: "already_started", startedSteps: ["push"] },
            };
          default:
            return changed ? approval : pending;
        }
      },
    ],
    [
      "GetInbox",
      (_principal, input) => {
        const page = readFixture("human-desk/DeskPage/basic") as { value: Awaited<ReturnType<Client["getInbox"]>> };
        const [entry] = page.value.entries;
        if (!entry) throw new Error("The inbox fixture has no entry");
        const { projectId, entryId, revision, labels, provenanceRef, disclosureScopeRef } = pending;
        const waiting = (itemId: string): unknown => ({
          ...entry,
          projectId,
          entryId,
          revision,
          thread: { itemId },
          links: [],
          actions: pending.actions,
          body: {
            schemaId: entry.body.schemaId,
            value: { variant: "inline", data: { variant: "approval", view: pending } },
            labels,
            provenanceRef,
            disclosureScopeRef,
          },
        });
        if (scenario === "review-rejected" && (input as { state?: string }).state === "open")
          return { ...page.value, entries: [] };
        if (scenario === "more-inbox" || scenario === "review-delivered")
          return { ...page.value, entries: [waiting("item-2")], next: "more" };
        return {
          ...page.value,
          entries: [waiting(NOTHING_OPEN.includes(scenario) ? "item-2" : "item-1")],
        };
      },
    ],
    [
      "GetCommand",
      (_principal, _input, params) => {
        if (scenario === "lost-start") throw new Error("Lost lookup");
        return receipts.get(params.commandId ?? "");
      },
    ],
    write("SubmitIntake"),
    ["GetResult", () => undefined],
    ...(scenario === "suggestions" ||
    scenario === "suggestions-refused" ||
    scenario === "no-suggestions" ||
    scenario === "suggestion-work"
      ? ([
          ["ListSuggestions", terminalSuggestionList],
          [
            "ListSuggestionWork",
            () => {
              const body =
                scenario !== "suggestion-work"
                  ? terminalSuggestionList()
                  : (() => {
                      const base = (
                        readFixture("work/SuggestionWorkList/examples") as {
                          value: { projectId: string; suggestions: Record<string, unknown>[] };
                        }
                      ).value;
                      return {
                        ...base,
                        suggestions: [
                          ...base.suggestions,
                          {
                            id: "retro-6.1",
                            resultDigest: digest("retro"),
                            labels: { untrusted: true, sensitive: false, uSources: ["retro"], sSources: [] },
                            state: "done",
                            measurement: { before: 4, after: 1 },
                            suggestion: {
                              title: "Shorten checks",
                              happened: ["EX-1"],
                              cost: "Two runs",
                              change: "Add instruction",
                              expect: "One run",
                              number: "checks",
                              kind: "factory",
                              own: { kind: "instruction", name: "all", text: "Run affected tests." },
                            },
                          },
                        ],
                      };
                    })();
              const commits = (body.suggestions as { id?: string; state?: string }[]).map((s) =>
                s.state === "done" && (s.id === "item-1.1" || s.id === "retro-6.1") ? "c".repeat(40) : "",
              );
              return commits.some(Boolean)
                ? new JsonWithHeaders(body, { [SUGGESTION_OWN_COMMITS_HEADER]: commits.join(",") })
                : body;
            },
          ],
          write("AnswerSuggestion", (_proof, payload) => {
            if (!validateAnswerSuggestion(payload) || payload.resultDigest !== digest("retro"))
              return "invalid_request";
            if (scenario === "suggestions-refused")
              throw new OperationProblem(
                "invalid_request",
                'Own instruction "wrong" must be one of all, lead, validator, researcher, implement, review, investigate.',
              );
            if (suggestionAnswers.has(payload.number)) return "stale_revision";
            suggestionAnswers.set(
              payload.number,
              payload.choice === "accept" ? (payload.number === 3 ? "accepted" : "done") : "declined",
            );
          }),
        ] satisfies Binding[])
      : []),
    write("SubmitDirection"),
    [
      "GetTicket",
      (_principal, _input, { id }) => {
        ticketReads += 1;
        const ticket = { projectId: "proj-1", key: id };
        if (scenario === "tracker-down" || (scenario === "transient-ticket" && ticketReads === 1))
          return { ...ticket, answer: { variant: "refusal", reason: "timeout" } };
        const paged = scenario === "paged-ticket";
        const changed = paged && ticketReads > 2;
        const revision = changed || (scenario === "changed-ticket" && writes.length === 0) ? "a" : "b";
        return {
          ...ticket,
          answer: {
            variant: "ticket",
            title: "Fix\u202e",
            description: paged ? "x".repeat(18_000) + (changed ? "changed" : "original") : "Body\nNext",
            comments: ["First\u034f", "Last"],
            labels: { untrusted: true, sensitive: false, uSources: ["issue"], sSources: [] },
            revision: `sha256:${revision.repeat(64)}`,
          },
        };
      },
    ],
    ...(scenario === "no-mark"
      ? []
      : ([
          [
            "GetApprovalMark",
            () => ({
              projectId: "proj-1",
              approvalId: "appr-1",
              scopeDigest: scenario === "other-mark" ? `sha256:${"0".repeat(64)}` : scope.scopeDigest,
              state: scenario.endsWith("critical") || scenario === "review-spend" ? "critical" : "not_critical",
              ...(scenario === "mark-left-out" ? {} : { mark: { hits: scenario === "mark-forged" ? [] : hits } }),
            }),
          ],
        ] satisfies Binding[])),
    [
      "GetApprovalQuestion",
      () => ({
        projectId: "proj-1",
        approvalId: "appr-1",
        challengeId: answered && scenario === "replaced" ? "challenge-newer" : "challenge-private",
        method: withoutCode ? "yes" : "totp",
        expiresAt: "2099-01-02T03:04:05.000Z",
        state: answered && scenario === "expired" ? "expired" : "issued",
      }),
    ],
    write("IssueApprovalChallenge", () => (scenario === "setup" ? "access_denied" : undefined)),
    write("SubmitApprovalDecision", (stepUp) => {
      if (scenario === "stale") {
        changed = true;
        return "stale_revision";
      }
      answered = true;
      if (scenario === "wrong") return "invalid_request";
      if (["expired", "replaced", "no-code-refused"].includes(scenario)) return "access_denied";
      if (scenario === "store-down") return "POLICY_STORE_UNAVAILABLE";
      const proof = withoutCode ? "yes" : "937581";
      if (stepUp && JSON.stringify(stepUp) !== JSON.stringify({ challengeId: "challenge-private", proof }))
        return "invalid_request";
      applied++;
    }),
  ];
  if (change)
    bindings.push([
      "GetEntryEvidence",
      (_principal, _input, { entryId, id }) => {
        if (scenario === "diff-missing") throw new Error("The connection ends without an answer");
        const sent = scenario === "diff-other" ? text("+something else", "") : change;
        const { projectId, labels, provenanceRef, disclosureScopeRef } = pending;
        return {
          projectId,
          entryId,
          memberId: id,
          mediaType: "text/x-diff",
          byteCount: scenario === "diff-short" ? change.length : sent.length,
          digest: digestOf(change),
          bytes: Buffer.from(scenario === "diff-short" ? sent.subarray(0, 4) : sent).toString("base64"),
          labels,
          provenanceRef,
          disclosureScopeRef,
        };
      },
    ]);
  if (scenario === "delivery")
    bindings.push([
      "GetDeliveryOrder",
      () => ({
        projectId: "proj-1",
        holder: { variant: "held", itemId: "item-1", stageId: "ship", claimedAt: "2026-01-02T03:04:05.000Z" },
        next: { variant: "ordered", itemIds: ["item-3", "item-2"] },
      }),
    ]);
  if (scenario === "asks") {
    const talk = { pipelineId: "pipe-1", runId: "run-1", revision: "3" };
    const at = { openedAt: "2026-01-02T03:04:05.000Z", waitUntil: "2099-01-02T03:04:05.000Z" };
    const question = { variant: "question", id: "ask-1", runId: "run-1", sequence: 1, revision: "1", ...at };
    const entries = [{ ...question, text: "Which\u202e?", options: ["Old", "New"], state: "open" }];
    bindings.push(
      ["GetWriterTalk", (_caller, _input, { id }) => ({ itemId: id, runId: "run-1", revision: "3", entries: [] })],
      [
        "GetWriterConversation",
        (_caller, _input, { id }) => ({
          ...talk,
          itemId: id,
          reviewedThrough: 0,
          entries: id === "item-2" ? entries : [],
        }),
      ],
      ["ListHumanSteps", () => ({ projectId: "proj-1", items: [] })],
    );
  }
  const missing = new Set([
    ...(scenario === "before-preview" ? ["GetTicket"] : []),
    ...(scenario.endsWith("before-progress") ? ["GetWorkProgress"] : []),
    // The other scenarios stand for a server from before a change could go back.
    ...(scenario.startsWith("returns:") || scenario === "merge-only" ? [] : ["GetApprovalReturns", "SendBackApproval"]),
  ]);
  const served = bindings.filter(([name]) => !missing.has(name));
  return { options, bindings: scenario === "unbound" ? [] : served, observed: () => ({ writes, applied }) };
}
