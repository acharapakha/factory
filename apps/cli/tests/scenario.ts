import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { operations } from "@acharapakha/factory-contracts/operations";
import { canonicalJson, type createClient } from "@acharapakha/factory-contracts/sdk";
import { roundRetryReason, TRACKER_STATUS_HEADER } from "@acharapakha/factory-contracts/words";
import { api, cli, factoryEnvironment } from "./cli-fixture.ts";

type Client = ReturnType<typeof createClient>;
type Approval = Awaited<ReturnType<Client["getApproval"]>>;
const readFixture = <T>(path: string): { value: T } =>
  JSON.parse(readFileSync(new URL(`../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"));

const digestOf = (bytes: Uint8Array): `sha256:${string}` =>
  `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
const digest = (value: Parameters<typeof canonicalJson>[0]) => digestOf(Buffer.from(canonicalJson(value)));
const text = (...lines: string[]) => Buffer.from(lines.join("\n"));
const roundRetry = roundRetryReason({ at: "2099-01-02T05:04:05.000Z", reason: "review_objected" });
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

/** Wire responses based on the terminal scenarios. Only the generated client crosses this boundary. */
function replies(scenario: string) {
  let takeoverReadyAt = 0;
  const fixtures = readFixture<Approval>("human-desk/ApprovalView/replacement");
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
  type Step = Approval["scope"]["steps"][number];
  const wireStep = (step: Omit<Step, "stepScopeDigest"> & { stepScopeDigest?: Step["stepScopeDigest"] }) => ({
    ...step,
    targetRef: { ...step.targetRef },
    conditions: step.conditions.map((condition) => ({ ...condition })),
  });
  scope.steps = scope.steps.map(({ stepScopeDigest: _, ...step }) => {
    step.targetRef.system = "github";
    if (scenario === "no-revision") {
      step.action = "github.create_issue";
      delete step.artifactRevision;
    }
    return { ...step, stepScopeDigest: digest(wireStep(step)) };
  });
  // Build the wire fixture's scope after replacing the step targets.
  const { kind, actionKind, actorRef, policyRevision, expiresAt, evidenceDigest, steps } = scope;
  scope.scopeDigest = digest({
    kind,
    actorRef: { ...actorRef },
    policyRevision,
    evidenceDigest,
    steps: steps.map(wireStep),
    ...(actionKind !== undefined && { actionKind }),
    ...(expiresAt !== undefined && { expiresAt }),
  });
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
  const writes: { operationName: string; payload: object; stepUp?: unknown; expectedRevision?: string }[] = [];
  let applied = 0;
  let approvalChanged = false;
  let challengeAnswered = false;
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
  const takeovers: string[] = [];
  type Binding = readonly [
    string,
    (input: Record<string, unknown>, params: Readonly<Record<string, string>>, proof?: unknown) => unknown,
  ];
  function write(
    operationName: string,
    decide: (proof: unknown, payload: object) => string | undefined = () => undefined,
  ): Binding {
    return [
      operationName,
      (input, _params, stepUp) => {
        const { commandId, schemaId, payload, expectedRevision } = input;
        if (
          typeof commandId !== "string" ||
          typeof schemaId !== "string" ||
          typeof payload !== "object" ||
          !payload ||
          (expectedRevision !== undefined && typeof expectedRevision !== "string")
        )
          throw new Error("Invalid command");
        if (operationName === "TakeOverWork") takeovers.push(commandId);
        writes.push({
          operationName,
          payload,
          ...(stepUp !== undefined && { stepUp }),
          ...(expectedRevision !== undefined && { expectedRevision }),
        });
        if (scenario === "lost-start" || scenario === "lost-cancel") throw new Error("Lost reply");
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
              "taking-over": operationName === "TakeOverWork" && reads < 3 ? "takeover_requires_end" : undefined,
              stopping: operationName === "TakeOverWork" && reads < 2 ? "takeover_requires_end" : undefined,
              "closed-ticket": "closed_ticket",
              "open-item": "open_item:item-9",
              "missing-workflow": "workflow_missing",
            }[scenario];
        const intake = operationName === "SubmitIntake";
        const accepted =
          (intake && scenario === "intake-pending") || (operationName === "CancelWork" && scenario === "taking-over");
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
                    id: intake || operationName === "TakeOverWork" ? "item-1" : "appr-1",
                    schemaId:
                      operationName === "TakeOverWork"
                        ? "urn:factory:work:WorkStatus:1"
                        : intake
                          ? "urn:factory:work:WorkItem:1"
                          : schemaId,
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
  const bindings: Binding[] = [
    [
      "GetWorkStatus",
      () => {
        const { value } = readFixture<object>("work/WorkStatus/waiting");
        reads += 1;
        if (scenario === "taking-over" && reads > 1)
          return { ...value, status: reads === 2 ? "stopping" : "cancelled" };
        if (scenario === "stopping") return { ...value, status: reads === 1 ? "stopping" : "cancelled" };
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
          "build-refused": "cancelled",
          takeover: "taken_over",
          closed: "closed",
          "closed-unproven": "closed",
          "review-rejected": "failed",
          "review-delivered": "closed",
          "no-merge": "closed",
          "merged-on-red": "closed",
        }[scenario];
        if (scenario.startsWith("paused")) {
          const items = [{ assignmentId: "task-1", state: "unknown", run: { runId: "run-1", phase: "superseded" } }];
          if (scenario === "paused-with-stop")
            items.push({ assignmentId: "task-2", state: "unknown", run: { runId: "run-2", phase: "stopped" } });
          const moved = scenario === "paused-meanwhile" && writes.length > 0;
          return {
            ...value,
            tasks: { variant: "known", items, omitted: 0 },
            status: moved ? "running" : "paused",
            revision: moved ? "8" : "7",
          };
        }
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
          "round-retry": { ...stage("ship"), tasks: none, lastTransitionAt: ago(0) },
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
        ...((scenario === "ended" || (scenario.endsWith("-meanwhile") && reads > 1)) && { endReason: "ci_failed" }),
        ...(scenario === "closed-unproven" && { endReason: "workflow_end_unproven:op-1" }),
        ...(scenario === "cancelled" && { endReason: "owner_cancelled" }),
        ...(scenario === "build-refused" && { endReason: "environment_refused" }),
        ...(["ci-wait", "red-wait", "host-wait", "before-progress", "step-under-way"].includes(scenario) && {
          ciWaitUntil: "2099-01-02T05:04:05.000Z",
        }),
        ...((scenario === "just-merged" || scenario.startsWith("wait-over")) && {
          ciWaitUntil: "2026-01-02T05:04:05.000Z",
        }),
        ...(scenario === "new-reason" && { endReason: "from_a_newer_server" }),
        ...(scenario === "round-retry" && { endReason: roundRetry }),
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
          "wait-lost": { pullRequest: { variant: "none" }, waitsFor: { kind: "standstill", reason: "lost" } },
          "ci-wait": { pullRequest: { ...pull, url }, waitsFor: { kind: "checks", reason: "ci_never_started" } },
          "red-wait": {
            pullRequest: { ...pull, url },
            waitsFor: { kind: "checks", reason: "ci_failed:unit_test:ci-ok" },
          },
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
        ...(scenario === "failed-check" && {
          providerReason: "claude, because it wrote the change before. claude 82% left, reset unknown.",
          failedCheck: {
            command: "pnpm run check:changed",
            output: "(fail) store > keeps order [5000.10ms]\n  ^ this test timed out after 5000ms.",
          },
        }),
        passes: [],
      }),
    ],
    [
      "GetTicketQueue",
      (input) => {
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
        const { refresh } = input;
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
      (input) => {
        const page = readFixture<Awaited<ReturnType<Client["listWork"]>>>("work/WorkList/two-items");
        const { projectId, items } = page.value;
        const [open, failed] = items;
        if (!open || !failed) throw new Error("The list fixture has too few items");
        if (scenario === "round-retry") {
          return {
            projectId,
            items: [
              {
                ...open,
                status: { ...open.status, status: "running", lastTransitionAt: new Date().toISOString() },
                reason: { ...open.reason, endReason: roundRetry },
              },
            ],
          };
        }
        if (scenario === "asks") {
          const next = Buffer.from(failed.status.itemId).toString("base64url");
          if (input.cursor !== next) return { projectId, items: [failed], next };
          const stage = { stageId: "implement", traversalSeq: 1, state: "unknown" };
          const tasks = {
            variant: "known",
            omitted: 0,
            items: [{ assignmentId: "task-1", state: "running", run: { runId: "run-1", phase: "idle" } }],
          };
          return { projectId, items: [{ ...open, status: { ...open.status, stage, tasks } }] };
        }
        if (scenario === "takeover") {
          const status = {
            ...failed.status,
            status: "taken_over",
            lastTransitionAt: "2026-01-02T03:04:05.000Z",
          };
          return { projectId, items: [{ ...failed, status, reason: { projectId, itemId: status.itemId } }] };
        }
        if (scenario === "nothing-started") return { projectId, items: [] };
        // The newest is over here, so the terminal has to put the open one first.
        const over = { ...failed, status: { ...failed.status, lastTransitionAt: "2026-01-02T03:04:05.000Z" } };
        const title = `Fix\n\u202e${"x".repeat(200)}`;
        // The cursor names the last item of its page, as the service makes it.
        const next = Buffer.from(open.status.itemId).toString("base64url");
        if (input.cursor === next) return { projectId, items: [{ ...over, ticket: { ...over.ticket, key: "EX-0" } }] };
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
    write("PauseWork"),
    write("StopWork"),
    write("SubmitSteer"),
    write("AnswerAsk"),
    write("ResumeWork", () => (scenario === "paused-meanwhile" ? "stale_revision" : undefined)),
    write("WithdrawApproval", () => (scenario === "approved" ? "access_denied" : undefined)),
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
    write("TakeOverWork"),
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
            return approvalChanged ? approval : pending;
        }
      },
    ],
    [
      "GetInbox",
      (input) => {
        const page = readFixture<Awaited<ReturnType<Client["getInbox"]>>>("human-desk/DeskPage/basic");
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
        if (scenario === "review-rejected" && input.state === "open") return { ...page.value, entries: [] };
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
      (_input, params) => {
        if (["lost-start", "lost-cancel", "intake-pending", "taking-over"].includes(scenario))
          throw new Error("Lost lookup");
        const receipt = receipts.get(params.commandId ?? "");
        if (scenario === "delegated-takeover" && receipt && "resultingRef" in receipt) {
          // A real cancellation can outlast the ordinary command receipt wait.
          takeoverReadyAt ||= Date.now() + 2_200;
          if (Date.now() < takeoverReadyAt) {
            const { resultingRef: _, ...pending } = receipt;
            return { ...pending, disposition: "accepted" };
          }
        }
        return receipt;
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
              if (scenario !== "suggestion-work") return terminalSuggestionList();
              const base = readFixture<{ projectId: string; suggestions: Record<string, unknown>[] }>(
                "work/SuggestionWorkList/examples",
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
            },
          ],
          write("AnswerSuggestion", (_proof, payload) => {
            if (
              !(
                "number" in payload &&
                typeof payload.number === "number" &&
                "choice" in payload &&
                "resultDigest" in payload
              ) ||
              payload.resultDigest !== digest("retro")
            )
              return "invalid_request";
            if (suggestionAnswers.has(payload.number)) return "stale_revision";
            suggestionAnswers.set(
              payload.number,
              payload.choice === "accept" ? (payload.number === 3 ? "accepted" : "done") : "declined",
            );
          }),
        ] satisfies Binding[])
      : []),
    ...(scenario === "handoffs"
      ? ([
          [
            "ListHandoffs",
            (input) => {
              const { words, itemId } = input as { words?: string; itemId?: string };
              return {
                projectId: "proj-1",
                handoffs:
                  words === "nothing" || itemId !== "item-1"
                    ? []
                    : [
                        {
                          format: 1,
                          handoffId: "handoff-1",
                          itemId: "item-1",
                          runId: "run-1",
                          author: "agent",
                          role: "writer",
                          typeOfWork: "implementation",
                          result: "done",
                          smooth: "yes",
                          recordedAt: "2026-01-01T10:00:00.000Z",
                          claims: {
                            typeOfWork: "implementation",
                            result: "done",
                            smooth: "yes",
                            decisions: [{ what: "Kept \u001b[2J it", why: "Two callers" }],
                          },
                          facts: { runState: "completed", durationMs: 90_000, pricedUsd: "1.25" },
                        },
                        {
                          format: 1,
                          handoffId: "handoff-question",
                          itemId: "item-1",
                          runId: "run-1",
                          author: "factory",
                          role: "question",
                          typeOfWork: "question",
                          result: "failed",
                          smooth: "unknown",
                          recordedAt: "2026-01-01T09:59:00.000Z",
                          facts: { question: { name: "lean_look", outcome: "timeout" } },
                        },
                      ],
              };
            },
          ],
          write("RemoveHandoff", (_proof, payload) =>
            "handoffId" in payload && payload.handoffId === "handoff-1" ? undefined : "invalid_request",
          ),
        ] satisfies Binding[])
      : []),
    write("SubmitDirection"),
    [
      "GetTicket",
      (_input, { id }) => {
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
        challengeId: challengeAnswered && scenario === "replaced" ? "challenge-newer" : "challenge-private",
        method: withoutCode ? "yes" : "totp",
        expiresAt: "2099-01-02T03:04:05.000Z",
        state: challengeAnswered && scenario === "expired" ? "expired" : "issued",
      }),
    ],
    write("IssueApprovalChallenge", () => (scenario === "setup" ? "access_denied" : undefined)),
    write("SubmitApprovalDecision", () => {
      if (scenario === "stale") {
        approvalChanged = true;
        return "stale_revision";
      }
      challengeAnswered = true;
      if (scenario === "wrong") return "invalid_request";
      if (["expired", "replaced", "no-code-refused"].includes(scenario)) return "access_denied";
      if (scenario === "store-down") return "POLICY_STORE_UNAVAILABLE";
      applied++;
    }),
  ];
  if (change)
    bindings.push([
      "GetEntryEvidence",
      (_input, { entryId, id }) => {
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
    const remark = { variant: "remark", id: "remark-1", text: "Keep it" };
    const entries = [
      { ...question, text: "Which\u202e?", options: ["Old", "New"], state: "open" },
      { ...remark, runId: "run-0", sequence: 2, state: "received" },
      { ...remark, id: "remark-2", runId: "run-1", sequence: 3, state: "pending" },
    ];
    bindings.push(
      ["GetWriterTalk", (_input, { id }) => ({ itemId: id, runId: "run-1", revision: "3", entries: [] })],
      [
        "GetWriterConversation",
        (_input, { id }) => ({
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
  return { bindings: scenario === "unbound" ? [] : served, observed: () => ({ writes, applied, takeovers }) };
}

export const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
export function problem(code = "access_denied", status = 404) {
  return { status, code, title: code, type: `urn:factory:problem:${code}`, retryable: false, correlationId: "corr-1" };
}

export function terminalServer(
  scenario: string,
  report?: object | null,
  timing?: object | "lost" | null,
  queue?: { body: object; refusalCodes: string; readinessCodes?: string },
) {
  const talk = scenario.startsWith("talk-");
  const delegated = scenario.startsWith("delegated-takeover");
  const { bindings, observed } = replies(talk ? "agent-at-work" : scenario);
  const handlers = new Map(bindings);
  const requests: string[] = [];
  let costReads = 0,
    stepReads = 0;
  if (bindings.length && !handlers.has("GetWriterConversation"))
    handlers.set("GetWriterConversation", (_, { id }) => {
      if (talk) return undefined;
      return { itemId: id, pipelineId: "pipe-1", runId: "run-1", revision: "3", reviewedThrough: 0, entries: [] };
    });
  if (scenario === "received") {
    handlers.set("ListHumanSteps", () => {
      stepReads++;
      return { projectId: "proj-1", items: [] };
    });
    handlers.set("GetHumanStepDetails", () => undefined);
  }
  if (report !== undefined)
    handlers.set("GetProjectSpend", () => {
      costReads++;
      return report ?? undefined;
    });
  if (timing !== undefined)
    handlers.set("GetWorkTiming", () => {
      if (timing === "lost") throw new Error("Lost");
      return timing ?? undefined;
    });
  if (queue) {
    handlers.set("GetTicketQueue", () => queue.body);
    handlers.set("ListWork", () => (scenario === "no-work-list" ? undefined : { projectId: "proj-1", items: [] }));
  }
  const routes = operations
    .filter((op) => handlers.has(op.operationId))
    .map((op) => ({ ...op, pattern: new RegExp(`^${op.path.replace(/\{(\w+)\}/g, "(?<$1>[^/]+)")}$`) }));
  const baseUrl = api(async (req, res) => {
    requests.push(req.url);
    const { pathname, searchParams } = new URL(req.url, "https://factory.invalid");
    const send = (data: unknown, status = 200) =>
      res
        .writeHead(status, {
          "content-type": status >= 400 ? "application/problem+json" : "application/json",
          "cache-control": "no-store",
          "content-disposition": "attachment",
        })
        .end(JSON.stringify(data));
    if (pathname === "/versions") return send(versions);
    const chat = req.headers.authorization === "Bearer synthetic-chat";
    if (!chat && req.headers.authorization !== "Bearer synthetic-alice")
      return send(problem("unauthenticated", 401), 401);
    if (pathname === "/v1/capabilities")
      return send({
        versions,
        authorizedChoices: scenario === "missing-workflow" ? ["proj-1", "proj-2"] : ["proj-1"],
        operations: [],
      });
    if (pathname.endsWith("/capabilities")) {
      const allowed = routes.filter((op) =>
        delegated
          ? ["GetCommand", "TakeOverWork"].includes(op.operationId)
          : !chat || op.method === "GET" || op.operationId === "SubmitIntake",
      );
      return send({
        versions,
        projectId: "proj-1",
        name: "one",
        operations: allowed.map((op) => op.operationId),
        channels: [],
      });
    }
    const route = routes.find((op) => op.method === req.method && op.pattern.test(pathname));
    if (!route || (scenario === "disconnect" && pathname.includes("item-1"))) return res.destroy();
    const { operationId: name } = route;
    if (scenario === "takeover" && (name === "ListWork" || name === "GetWorkStatus"))
      res.setHeader(TRACKER_STATUS_HEADER, JSON.stringify([["done", "2026-01-02T03:12:34.000Z"]]));
    if (name === "GetApprovalMark" && scenario === "mark-expired") return send(problem("unauthenticated", 401), 401);
    if (name === "GetWriterConversation" && scenario === "talk-lost") return res.destroy();
    if (name === "GetWriterConversation" && scenario === "talk-withheld")
      return send(problem("POLICY_STORE_UNAVAILABLE", 503), 503);
    if (name === "GetTicketQueue" && queue?.refusalCodes)
      res.setHeader("Factory-Ticket-Label-Refusals", queue.refusalCodes);
    if (name === "GetTicketQueue" && queue?.readinessCodes)
      res.setHeader("Factory-Ticket-Readiness", queue.readinessCodes);
    if (name === "AnswerSuggestion" && scenario === "suggestions-refused")
      return send(
        {
          ...problem("invalid_request", 400),
          title:
            'Own instruction "wrong" must be one of all, lead, validator, researcher, implement, review, investigate.',
        },
        400,
      );
    const challengeId = req.headers["factory-challenge-id"];
    const proof = challengeId ? { challengeId, proof: req.headers["factory-step-up"] } : undefined;
    const input: Record<string, unknown> =
      req.method === "GET"
        ? Object.fromEntries(searchParams)
        : JSON.parse(Buffer.concat(await req.toArray()).toString());
    const value = handlers.get(name)?.(input, route.pattern.exec(pathname)?.groups ?? {}, proof);
    if (name === "TakeOverWork" && scenario === "taking-over" && observed().takeovers.length > 1)
      res.setHeader("Factory-Work-Folder", "2027-01-02T03:04:05.000Z,%2Fkept");
    if (name === "GetCommand" && scenario === "delegated-takeover-lost-poll") return res.destroy();
    if (name === "TakeOverWork" && delegated) {
      if (observed().takeovers.length === 1 && value && typeof value === "object" && "resultingRef" in value) {
        const { resultingRef: _, ...receipt } = value;
        return send({ ...receipt, disposition: "accepted" }, route.status);
      }
      const at = "2026-01-02T03:04:05.000Z";
      const handoff = {
        at,
        actor: { kind: "agent", name: "outside-agent" },
        branch: "work/branch",
        pullRequest: { variant: "known", repository: "team/project", number: 42 },
        review: {
          projectId: "proj-1",
          itemId: "item-1",
          review: {
            variant: "answered",
            runId: "run-2",
            headRevision: "5".repeat(40),
            diffDigest: `sha256:${"6".repeat(64)}`,
            answer: "changes_requested",
            summary: "Review ".repeat(200),
            reasons: Array.from({ length: 3 }, () => ({ code: "incorrect", text: "Reason ".repeat(200), paths: [] })),
            lookedAt: Array.from({ length: 25 }, () => "Checked behavior ".repeat(15)),
          },
        },
        folders: [
          {
            until: at,
            path: "/kept",
            conversation: { program: "codex", id: "9a7a5d19-69c3-4788-a197-70b895dec048" },
            resumeCommand: "ignored",
          },
        ],
      };
      res.setHeader("cache-control", "no-store");
      return send({ receipt: value, handoff }, route.status);
    }
    if (name === "TakeOverWork" && scenario === "cancelled") {
      const id = "9a7a5d19-69c3-4788-a197-70b895dec048";
      res.setHeader(
        "Factory-Work-Folder",
        [
          "2027-01-02T03:04:05.000Z",
          encodeURIComponent("/a's $(pwd)"),
          `claude:${id}`,
          "%2Fb",
          `other:${id}`,
          "%2Fc",
          `codex:${id};echo`,
        ].join(","),
      );
    }
    if (name === "GetWorkReason" && scenario === "build-refused") {
      const output = 'Step 2/3 : RUN install\nPackage "café" failed\nUse allowedHosts: [packages.example]';
      res.setHeader("Factory-Environment-Failure", Buffer.from(output).toString("base64"));
    }
    if (name === "ListSuggestionWork" && value && typeof value === "object" && "suggestions" in value) {
      const list = value.suggestions as { id?: string; state?: string }[];
      const commits = list.map((s) =>
        s.state === "done" && (s.id === "item-1.1" || s.id === "retro-6.1") ? "c".repeat(40) : "",
      );
      if (commits.some(Boolean)) res.setHeader("Factory-Suggestion-Own-Commits", commits.join(","));
    }
    return value === undefined ? send(problem(), 404) : send(value, route.status);
  });
  return { baseUrl, observed: async () => ({ ...observed(), requests, costReads, stepReads }) };
}

export async function setup(scenario = "pending", report?: object | null, timing?: object | "lost" | null) {
  const server = terminalServer(scenario, report, timing);
  const env = await factoryEnvironment(server.baseUrl);
  return {
    ...server,
    stateDir: env.FACTORY_STATE_DIR,
    run: (...args: string[]) => cli(env, args),
    terminal: (answer: string, ...args: string[]) => cli(env, args, answer),
  };
}
