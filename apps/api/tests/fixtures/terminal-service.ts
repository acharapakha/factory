import { readFileSync } from "node:fs";
import type { ClientPrincipal } from "@acharapakha/factory-contracts";
import { approvalScopeDigest, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
import type { createClient } from "@acharapakha/factory-contracts/sdk";
import type { ClientAuth } from "@acharapakha/factory-ports/client-auth";
import { principal } from "./client-sessions.ts";

type Client = ReturnType<typeof createClient>;
type Approval = Awaited<ReturnType<Client["getApproval"]>>;
const readFixture = (path: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../../../../packages/contracts/fixtures/valid/${path}.json`, import.meta.url), "utf8"),
  );

export function terminalFixture(scenario: string) {
  const fixtures = readFixture("human-desk/ApprovalView/replacement") as { value: Approval };
  const approval = fixtures.value;
  const { scope } = approval;
  if (scenario === "no-revision") {
    Object.assign(scope, { kind: "action", actionKind: "ordinary", expiresAt: "2099-01-01T00:00:00.000Z" });
    scope.steps = scope.steps.slice(0, 1);
  }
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
  const pending: Approval = { ...approval, state: "pending", actions: [action], title: "Changes\x1b[2J\nReview" };
  pending.consequences = { approve: "Do these steps:\n1. Push\x1b[2J", deny: "Nothing is pushed." };
  if (scenario === "long-text") {
    pending.title = `Fix\u200b\u{e0041}${"x".repeat(5000)}`;
    pending.consequences.approve = `push a change.\nText: "${"y".repeat(5000)}"\n1. Push commit ${"1".repeat(40)}.`;
  }
  delete pending.voidCause;
  delete pending.successorApprovalId;
  const writes: { operationName: string; payload: object; stepUp: unknown }[] = [];
  let applied = 0;
  let changed = false;
  let answered = false;
  const receipts = new Map<string, object>();
  type Binding = readonly [
    string,
    (caller: ClientPrincipal, input: unknown, params: Readonly<Record<string, string>>, proof?: unknown) => unknown,
  ];
  function write(operationName: string, decide: (proof: unknown) => string | undefined = () => undefined): Binding {
    return [
      operationName,
      (_principal, input, _params, stepUp) => {
        const { commandId, schemaId, payload } = input as { commandId: string; schemaId: string; payload: object };
        writes.push({ operationName, payload, stepUp });
        if (
          operationName === "SubmitApprovalDecision" &&
          (!("expectedDigest" in payload) || payload.expectedDigest !== scope.scopeDigest)
        )
          throw new Error("Decision does not match the reviewed scope");
        const stored = receipts.get(commandId);
        if (stored) return stored;
        const code = decide(stepUp);
        const reason = { "closed-ticket": "closed_ticket", "open-item": "open_item:item-9" }[scenario];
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
            ? { decline: { code: "invalid_request", recovery: { variant: "ref", recoveryRef: reason } } }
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
    visibleProjects: () => [{ projectId: approval.projectId, name: "one" }],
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
    "agent-at-work",
    "agent-not-there",
    "shipping",
    "step-under-way",
    "unknown",
  ];
  let reads = 0;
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
          "no-merge": "closed",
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
          received: { status: "received", stage: undefined, tasks: none, lastTransitionAt: ago(1) },
          "not-taken-up": { status: "received", stage: undefined, tasks: none, lastTransitionAt: ago(6) },
          "received-before": { status: "received", stage: undefined, tasks: none, lastTransitionAt: undefined },
          "run-stopped": { ...stage("implement"), tasks: tasks({ runId: "run-1", phase: "stopped" }) },
          "one-asks": { ...stage("implement"), tasks: tasks(run, { runId: "run-2", phase: "awaiting_input" }) },
          "agent-not-there": { ...stage("implement"), tasks: none },
          "agent-at-work": {
            ...stage("implement"),
            tasks: tasks(run),
            lastTransitionAt: ago(125),
          },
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
        ...(scenario === "cancelled" && { endReason: "owner_cancelled" }),
        ...(["ci-wait", "red-wait", "host-wait", "before-progress", "step-under-way"].includes(scenario) && {
          ciWaitUntil: "2099-01-02T05:04:05.000Z",
        }),
        ...((scenario === "just-merged" || scenario.startsWith("wait-over")) && {
          ciWaitUntil: "2026-01-02T05:04:05.000Z",
        }),
        ...(scenario === "new-reason" && { endReason: "from_a_newer_server" }),
      }),
    ],
    [
      "GetWorkProgress",
      () => {
        const pull = { variant: "known", repository: "example-org/example-repo", number: 12 };
        const url = "https://github.com/example-org/example-repo/pull/12";
        const mergeRevision = "4".repeat(40);
        const known: Record<string, object> = {
          "ci-wait": { pullRequest: { ...pull, url }, waitsFor: { kind: "checks", reason: "ci_never_started" } },
          "red-wait": {
            pullRequest: { ...pull, url },
            waitsFor: { kind: "checks", reason: "ci_failed:unit_test:ci-ok" },
          },
          "red-between": { pullRequest: { ...pull, url }, waitsFor: { kind: "checks", reason: "ci_failed:unit_test" } },
          "host-wait": { pullRequest: { variant: "unknown" }, waitsFor: { kind: "code_host" } },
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
      "GetSpend",
      () => {
        if (scenario === "member") return undefined;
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
      () => {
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
        if (scenario === "more-inbox") return { ...page.value, entries: [waiting("item-2")], next: "more" };
        return {
          ...page.value,
          entries: [waiting(NOTHING_OPEN.includes(scenario) ? "item-2" : "item-1")],
        };
      },
    ],
    ["GetCommand", (_principal, _input, params) => receipts.get(params.commandId ?? "")],
    write("SubmitIntake"),
    [
      "GetApprovalQuestion",
      () => ({
        projectId: "proj-1",
        approvalId: "appr-1",
        challengeId: answered && scenario === "replaced" ? "challenge-newer" : "challenge-private",
        method: scenario.startsWith("no-code") ? "yes" : "totp",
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
      const proof = scenario === "no-code" ? "yes" : "937581";
      if (stepUp && JSON.stringify(stepUp) !== JSON.stringify({ challengeId: "challenge-private", proof }))
        return "invalid_request";
      applied++;
    }),
  ];
  const served = scenario.endsWith("before-progress")
    ? bindings.filter(([name]) => name !== "GetWorkProgress")
    : bindings;
  return { options, bindings: scenario === "unbound" ? [] : served, observed: () => ({ writes, applied }) };
}
