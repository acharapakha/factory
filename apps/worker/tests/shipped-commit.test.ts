import { afterEach, describe, expect, it, mock } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ChangeSummary,
  type ReviewAnswer,
  validateApprovalEvidenceBundle,
  validateApprovalScope,
  validateAssignmentId,
  validateCriticalMark,
  validateDelegateInput,
  validateItemId,
  validateRequestIdentity,
  validateSettingsSnapshot,
  validateStepDispatchRequest,
  validateWorkTypePackEntry,
  type WorkTypePackEntry,
} from "@acharapakha/factory-contracts";
import { digest, type JsonValue } from "@acharapakha/factory-contracts/digest";
import {
  type BrokerApproval,
  type BrokerTransaction,
  brokerActivities,
  publicationFindings,
  readShipment,
} from "@acharapakha/factory-features/broker/activities";
import { approvalActivities } from "@acharapakha/factory-features/human-desk/activities";
import { chooseWorkType } from "@acharapakha/factory-features/intake/api";
import { planPublication, shipActivities, shipStore } from "@acharapakha/factory-features/ship/activities";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import type { Reads } from "@acharapakha/factory-platform-db";
import * as platformDb from "@acharapakha/factory-platform-db";
import { parse } from "yaml";
import { criticalFacts } from "../src/bindings/critical.ts";
import { reviewSource } from "../src/bindings/review-return.ts";
import { shipping, writesIn } from "../src/bindings/shipping.ts";
import { fixture, ids, intake, proposal, service } from "./fixtures.ts";
import {
  attempt,
  baseRevision,
  change,
  headRevision,
  item,
  itemId,
  labels,
  options,
  prior,
  read,
  repo,
  resolver,
  run,
  scope,
  secondWriterTurn,
  stored,
  writer,
} from "./shipping-fixture.ts";
import { gitHistory } from "./stand-ins/code-host-programs.ts";
import { diskCodeHost } from "./stand-ins/remote.ts";

const joined = {
  from: headRevision,
  previousBase: baseRevision,
  baseRevision: "c".repeat(40),
  headRevision: "d".repeat(40),
  mirror: "copy",
};

function stage() {
  if (!validateItemId(itemId)) throw new Error("invalid item");
  return { ...scope, itemId, projectId: ids.projectId, requestId: "req", stageId: "ship" };
}
const route = (...names: string[]) => names.map((stageId) => ({ stageId, traversalId: stageId }));
const pack: unknown = parse(
  readFileSync(
    new URL("../../../packages/packs/pack-ticket/work-types/ticket-with-review.yaml", import.meta.url),
    "utf8",
  ),
);

// A review cannot replace the last completed writer, even if it records its own commit.
function acrossReview(
  rows: Awaited<ReturnType<Reads["traversalRuns"]>>,
  review: Awaited<ReturnType<Reads["traversalRuns"]>>,
) {
  return read({
    item: async () => ({
      ...item,
      workType: "ticket_with_review",
      route: [
        { stageId: "implement", traversalId: "first" },
        { stageId: "review", traversalId: "first-review" },
        ...item.route.map((step) => (step.stageId === "writer" ? { ...step, stageId: "implement" } : step)),
      ],
    }),
    traversalRuns: async (_, id) => (id === "first" ? [prior] : id === "review" ? review : rows),
  });
}
async function ticketShipping() {
  const { workTypes, roles } = await loadPacks();
  return shipping({ ...options, workTypes, writes: writesIn(roles) });
}

const proof = {
  ...ids,
  itemId,
  branch: "factory/item-1",
  repo,
  baseBranch: "main",
  approvalId: "yes",
  number: 1,
  prNumber: 7,
  representationDigest: digest("pr"),
  baseRevision,
  headRevision: prior.headRevision,
};
function returned(body: typeof proof, extra: Partial<Reads> = {}) {
  return read({
    earlierPass: async () => "prior",
    returns: async () => [{ kind: "automatic_return", approvalId: "yes", number: 1, recordId: "red" }],
    shipRecord: async () => ({ body }),
    ...extra,
  });
}
const recordOf = (pass: string) => ({
  request: { traversalId: pass, number: 1 },
  result: { variant: "joined" },
  joined,
});

async function publication() {
  const ship = resolver();
  const db = read();
  const source = await ship.resolve({ ...proposal, scope: { ...proposal.scope, ...stage() } }, db);
  const planned = await ship.source(stage(), db);
  if (!planned) return expect.unreachable();
  const { proposal: plan } = planPublication(stage(), planned);
  return published(source, plan);
}
function published(
  source: Awaited<ReturnType<ReturnType<typeof resolver>["resolve"]>>,
  proposal: typeof import("./fixtures.ts").proposal,
) {
  const { branch, repo, baseBranch, headRevision } = source;
  const { operationKey } = proposal;
  const operationId = digest([ids.projectId, operationKey]);
  const approvalId = "publish";
  const prNumber = 7;
  const representationDigest = digest(headRevision);
  const steps = proposal.steps.map(({ stepId, destination }) => ({
    action: destination.effectClass,
    destination,
    facts: {
      stepId,
      operationKey,
      action: destination.effectClass,
      audience: digest("public"),
      targetRef: { system: "host", object: stepId },
      artifactRevision: headRevision,
      conditions: [],
      observedAt: destination.checkedAt,
      finalRepresentationDigest: representationDigest,
    },
    ...(stepId === "pr" && { rendered: { digest: representationDigest } }),
  }));
  const storedSource: JsonValue = JSON.parse(JSON.stringify(source));
  const body = {
    operationId,
    proposal,
    approvalId,
    source,
    steps,
    verifiedPrNumber: prNumber,
    bindingDigest: digest([
      storedSource,
      steps.map(({ action, destination, facts }) => [
        action,
        destination.reach,
        facts.targetRef,
        facts.audience,
        representationDigest,
        null,
        null,
      ]),
    ]),
    plan: {
      ...proposal,
      tag: "complete",
      steps: proposal.steps.map(({ stepId: stepKey, dependsOn }) => ({
        stepKey,
        dependsOn,
        receipt: { stepKey, tag: "verified", how: "probe" },
      })),
    },
    attempts: proposal.steps.map(({ stepId, destination }) => ({
      authorization: { tag: "consumed" },
      request: {
        operationId,
        operationKey,
        stepId,
        scope: proposal.scope,
        dispatchAttemptId: stepId,
        approval: { approvalId, stepScopeDigest: digest(stepId) },
      },
      check: {
        approvalId,
        operationId,
        operationKey,
        stepId,
        evidenceRef: stepId,
        result: "allowed",
        destination,
        policyRevision: "one",
        generationValid: true,
        targetPreconditionsMatch: true,
        digestMatches: true,
        audienceMatches: true,
        conditionsSatisfied: true,
        revocationClear: true,
        approvalValid: true,
      },
    })),
    observations: proposal.steps.map(({ stepId, probeContract: probe, targetRef }) => ({
      stepId,
      ref: stepId,
      result: { variant: "present_matching", targetRef, evidenceRef: stepId },
      observation: {
        variant: "present_matching",
        targetId: stepId === "push" ? `refs/heads/${branch}` : `${repo.owner}/${repo.name}#${prNumber}`,
        evidence: { probe, branch, headSha: headRevision, baseRef: baseBranch, prNumber, representationDigest },
      },
    })),
  };

  return { body, openedAt: 2 };
}

describe("shipped commit", () => {
  const cleanups: (() => unknown)[] = [];
  afterEach(() => {
    const errors: unknown[] = [];
    for (const cleanup of cleanups.splice(0).reverse()) {
      try {
        cleanup();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, "Fixture cleanup failed");
  });

  // A reviewer cannot replace the writer's change, even if it committed something.
  it("selects only a unique completed writer with a sealed journal", async () => {
    const ship = resolver();
    expect(await ship.writer(scope, read())).toMatchObject({ headRevision, assignmentId: ids.assignmentId });
    expect(await ship.reviewed(itemId, "review", read())).toMatchObject({
      workspace: { baseRevision: headRevision },
      writers: { providers: ["claude"] },
    });
    for (const rows of [
      { traversalRuns: async () => [run, run] },
      { traversalRuns: async () => [{ ...run, headRevision: null }] },
      { runResult: async () => null },
    ]) {
      expect(await ship.writer(scope, read(rows))).toBeNull();
    }
  });

  // A retry must never inherit sensitive text or a partial diff from the previous try.
  it("accepts only safe complete prior changes", async () => {
    const ship = resolver();
    const mirror = `journal-${"1".repeat(64)}`;
    expect(await ship.carry(itemId, headRevision, read({ changeJournal: async () => mirror }))).toMatchObject({
      diffDigest: change.diffDigest,
      merge: { baseRevision: change.baseRevision, headRevision, mirror },
    });
    for (const summary of [
      { ...change, truncated: true },
      { ...change, labels: { ...labels, sensitive: true, sSources: ["private"] } },
    ]) {
      expect(await ship.carry(itemId, headRevision, read({ changeSummary: async () => summary }))).toBeUndefined();
    }
  });

  // The reviewed commit remains the writer's, while a joined change can ship only on matching ancestry.
  it("rejects foreign joins and selects the stored joined revision", async () => {
    const store = (from: string) =>
      read({
        shipRecords: async () => [
          {
            request: { ...scope, number: 1 },
            writerTraversalId: "writer",
            result: { variant: "joined" },
            joined: { ...joined, from },
          },
        ],
        changeSummary: async (_, head) =>
          head === joined.headRevision ? { ...change, ...joined, diffDigest: digest("joined") } : change,
      });
    const ship = resolver();
    expect(await ship.lastChange(itemId, store("other"))).toEqual({ headRevision, finishedRevision: headRevision });
    expect(await ship.lastChange(itemId, store(headRevision))).toEqual({
      headRevision: joined.headRevision,
      finishedRevision: headRevision,
    });
    expect(await ship.carry(itemId, joined.headRevision, store(headRevision))).toMatchObject({
      diffDigest: digest("joined"),
    });
    expect(await ship.writer(scope, store(headRevision))).toMatchObject({ headRevision });
  });

  // Public descriptions must redact private commands without losing failure evidence and refuse unsafe messages.
  it("checks commit text, paths and command lines before publication", async () => {
    const input = { ...proposal, scope: { ...proposal.scope, traversalId: "ship" } };
    const resolve = (summary: ChangeSummary, message?: string) =>
      resolver(message).resolve(input, read({ changeSummary: async () => summary }));
    const text = await resolve({
      ...change,
      checks: [{ command: "owner@example.org", end: { variant: "exited", exitCode: 1 } }],
    });
    expect(text.body).toContain("one command, not shown: FAILED with exit code 1");
    expect(text.body).not.toContain("owner@example.org");
    await expect(resolve(change, "owner@example.org")).rejects.toThrow(/withheld/);
    await expect(
      resolve({
        ...change,
        files: [{ path: "owner@example.org", status: "added", additions: 1, deletions: 0, binary: false }],
      }),
    ).rejects.toThrow(/withheld/);
  });

  // A failed push can resume only the writer who sealed the original change, never a reviewer or a foreign branch.
  it("checks the returned pull request before resuming the writer", async () => {
    const ship = resolver();
    const request = { ...scope, traversalId: "writer", assignmentId: ids.assignmentId };
    const store = (branch: string, head: string) => returned({ ...proof, branch, headRevision: head });
    expect(await ship.earlier(request, store("factory/item-1", headRevision))).toEqual({
      headRevision,
      journalId: "journal",
    });
    expect(
      await ship.earlier({ ...request, traversalId: "review" }, store("factory/item-1", headRevision)),
    ).toBeUndefined();
    await expect(ship.earlier(request, store("other", headRevision))).rejects.toThrow(/does not match/);
    await expect(ship.earlier(request, store("factory/item-1", "c".repeat(40)))).rejects.toThrow(/writer's own/);
  });

  // A program cannot approve after new owner input, nor inherit the worker's service identity by name.
  it("a program's approval covers the owner's words on its card and none after it", async () => {
    const request = fixture("effects/StepDispatchRequest/approved", validateStepDispatchRequest);
    const snapshot = fixture("settings/SettingsSnapshot/machine-scoped", validateSettingsSnapshot);
    const gate = fixture("security/ApprovalScope/gate", validateApprovalScope);
    const scope = { ...gate, steps: gate.steps.map((step) => ({ ...step, action: "merge" })) };
    const decision = {
      approval: "owner" as const,
      untaintedApprover: true,
      destinationCheck: true,
      releasePath: false,
      tainted: false,
    };
    const remark = { id: "remark", digest: digest("remark"), kind: "remark" as const };
    const answer = { id: "answer", digest: digest("answer"), kind: "answer" as const, askId: "q", optionId: "o" };
    type Input = Awaited<ReturnType<Reads["ownerInput"]>>[number];
    const delivered = (entry: typeof remark | typeof answer, state: Input["state"]): Input => ({
      ...entry,
      runId: ids.runId,
      sequence: 1,
      state,
    });
    interface ApprovalCase {
      via?: string;
      input?: Input[];
      bound?: (typeof remark | typeof answer)[];
      rules?: string[];
      questions?: string[];
      history?: Awaited<ReturnType<Reads["returns"]>>;
      passthrough?: boolean;
      privatePaths?: string[];
      missingItem?: boolean;
    }
    const allowed = async ({
      via = "helper",
      input = [],
      bound = [],
      rules = [],
      questions = [],
      history = [],
      passthrough = true,
      privatePaths,
      missingItem = false,
    }: ApprovalCase = {}) => {
      const mark = { hits: rules.map((rule) => ({ rule, reason: "Look.", subjects: ["one"], subjectCount: 1 })) };
      const hash = digest(mark);
      const publication = {
        ...gate,
        steps: gate.steps.map((step, i) => ({
          ...step,
          operationKey: "publish",
          action: i === 0 ? "git_push" : "open_pr",
        })),
      };
      const itemId = request.scope.itemId;
      if (!itemId) return expect.unreachable();
      const store = read({
        item: async () => ({ ...item, route: item.route.filter((step) => step.stageId !== "review") }),
        settingsSnapshot: async () => ({ snapshotId: snapshot.snapshotHash, snapshot }),
        approval: async () => ({
          approver: {
            ...service,
            kind: via === "human" ? "human" : privatePaths ? "service" : "client",
            ...(via !== "human" && { via }),
          },
          waiter: { kind: "item", itemId },
          state: { tag: "approved", scope: via === "publication-rule" ? publication : scope },
          bindingDigest: hash,
          previousApprovalId: null,
          successorApprovalId: null,
          voidedAt: null,
          startedSteps: [],
          openedAt: 1,
          changedAt: 1,
          bundle: {
            operationKey: "op",
            labels,
            items: [{ variant: "other", ref: { ...intake.contentRef, kind: "critical_mark" }, digest: hash }],
          },
        }),
        shipRecords: async () => [{ mark, facts: { ownerInput: bound, projectPaths: [] } }],
        effect: async () => ({
          operationId: "push",
          proposal,
          state: "planned",
          bindingDigest: hash,
          steps: [],
          body: { source: { published: { privatePaths } } },
        }),
        ownerInput: async () => input,
        returns: async () => history,
        openQuestions: async () => questions,
      });
      return (
        await shipping({ ...options, passthrough, reviewApproval: true }).access(
          missingItem ? { ...request, scope: { projectId: request.scope.projectId } } : request,
          decision,
          store,
        )
      ).approverEligible;
    };
    const answered = { bound: [answer], rules: ["owner_answer"] };
    expect(
      await Promise.all([
        allowed(),
        allowed({ ...answered, input: [delivered(answer, "pending")] }),
        allowed({ ...answered, input: [delivered(answer, "received")] }),
        allowed({ bound: [remark], rules: ["open_finding"], input: [delivered(remark, "received")] }),
        allowed({ via: "human", input: [delivered(remark, "received")] }),
      ]),
    ).toEqual([true, true, true, true, true]);
    expect(
      await Promise.all([
        allowed({ input: [delivered(remark, "received")] }),
        allowed({ ...answered, input: [delivered(answer, "received"), delivered(remark, "pending")] }),
        allowed({ bound: [answer], input: [delivered(answer, "received")] }),
        allowed({ questions: ["q"] }),
        allowed({ history: [{ kind: "sent_back", approvalId: "yes", recordId: "back", number: 1 }] }),
        allowed({ rules: ["taken_back"] }),
        allowed({ missingItem: true }),
      ]),
    ).toEqual([false, false, false, false, false, false, false]);
    expect(await allowed({ via: "publication-rule" })).toBe(false);
    expect(await allowed({ via: "publication-rule", passthrough: false, privatePaths: [] })).toBe(true);
    expect(await allowed({ via: "publication-rule", passthrough: false, privatePaths: ["private"] })).toBe(false);
    expect(await allowed({ via: "agent-review", passthrough: false })).toBe(false);
  });

  // A second read under lock must reject an obsolete review even if the change is still the same.
  it("binds a return to the assessed writer and review", async () => {
    const itemId = proposal.scope.itemId;
    if (!itemId) return expect.unreachable();
    const request = {
      projectId: ids.projectId,
      itemId,
      stageId: "ship",
      traversalId: "ship",
      requestId: "req",
      approvalId: "approval",
    };
    const answer: ReviewAnswer = {
      schemaVersion: 1,
      headRevision,
      diffDigest: change.diffDigest,
      answer: "ask_owner",
      summary: "Check the change",
      reasons: [{ code: "not_the_ticket", text: "Missing test", paths: ["a.ts"] }],
      lookedAt: ["a.ts"],
    };
    const store = (summary: string, mayReturn = true) =>
      read({
        shipRecords: async (kind) => (kind === "assessment" ? [{ mayReturn }] : []),
        approval: async () => null,
        review: async () => ({
          runId: ids.runId,
          phase: "completed",
          traversalId: "review",
          headRevision,
          answer: { ...answer, summary },
        }),
      });
    const { writer } = resolver();
    expect(await reviewSource(store("first", false), request, writer)).toBeNull();
    const source = await reviewSource(store("first"), request, writer);
    if (!source) return expect.unreachable();
    expect(await source.verify(store("first"), request)).toBe(ids.runId);
    expect(await source.verify(store("changed"), request)).toBeNull();
  });

  // A new writer may not see a reviewer’s sensitive input or an account address in an objection.
  it("requires complete public provenance for a joined objection", async () => {
    const { carry } = resolver();
    const diffDigest = digest("joined");
    const reviewer = ids.runId;

    const retry = (sensitive: boolean, summary: string) =>
      carry(
        itemId,
        joined.headRevision,
        read({
          shipRecords: async () => [{ request: { ...scope, number: 1 }, result: { variant: "joined" }, joined }],
          changeSummary: async (_, head) =>
            head === joined.headRevision ? { ...change, ...joined, diffDigest } : change,
          review: async () => ({
            runId: reviewer,
            phase: "completed",
            traversalId: "review",
            headRevision: joined.headRevision,
            answer: {
              schemaVersion: 1,
              headRevision: joined.headRevision,
              diffDigest,
              answer: "ask_owner",
              summary,
              reasons: [{ code: "not_the_ticket", text: "Missing test", paths: ["a.ts"] }],
              lookedAt: ["a.ts"],
            },
          }),
          reviewLabels: async () => ({
            ...labels,
            uSources: ["reviewer"],
            sensitive,
            sSources: sensitive ? ["private"] : [],
          }),
        }),
      );
    expect((await retry(false, "Missing test"))?.labels.uSources).toContain("reviewer");
    expect((await retry(true, "Missing test"))?.objection).toBeUndefined();
    expect((await retry(false, "owner%40example.org"))?.objection).toBeUndefined();
  });

  // A missing second result must never promote the first commit or let a contributor review it.
  it("a second writer goes on from the first one's commit, and the review knows both", async () => {
    const assignmentId = "document";
    if (!validateAssignmentId(assignmentId) || !validateWorkTypePackEntry(pack)) return expect.unreachable();
    const { roles } = await loadPacks();
    const entry = structuredClone(pack);
    const { definition, stageBindings } = entry;
    const [binding] = stageBindings;
    const passed = definition.edges.find(({ edgeId }) => edgeId === "impl_passed");
    const returned = definition.edges.find(({ onOutcome }) => onOutcome === "sent_back");
    if (!binding || !passed || returned?.to.variant !== "stage") return expect.unreachable();
    const workType = "code-docs";
    definition.typeId = workType;
    entry.description = "Implement the change in implement. Explain it in document.";
    definition.stages.splice(1, 0, { stageId: "document" });
    stageBindings.splice(1, 0, { ...binding, stageId: "document" });
    definition.edges.push({ ...passed, edgeId: "document_passed", from: "document" });
    passed.to = { variant: "stage", stageId: "document" };
    returned.to.stageId = "document";
    const workTypes = [pack, entry];
    expect(chooseWorkType(pack.definition.typeId, workTypes, workType).ok).toBe(true);
    for (const [from, onOutcome, stageId] of [
      ["implement", "passed", "review"],
      ["implement", "local_fix", "document"],
      ["document", "local_fix", "ship"],
      ["ship", "sent_back", "implement"],
    ] as const) {
      const bad = structuredClone(entry);
      bad.definition.edges.push({ edgeId: "extra", from, onOutcome, to: { variant: "stage", stageId } });
      expect(chooseWorkType(workType, [bad]).ok).toBe(false);
    }
    const third = structuredClone(entry);
    third.definition.stages.push({ stageId: "edit" });
    third.stageBindings.push({ ...binding, stageId: "edit" });
    const doc = third.definition.edges.find(({ edgeId }) => edgeId === "document_passed");
    if (!doc) return expect.unreachable();
    third.definition.edges.push({ ...doc, edgeId: "edit_passed", from: "edit" });
    doc.to = { variant: "stage", stageId: "edit" };
    expect(chooseWorkType(workType, [third]).ok).toBe(false);

    const ship = shipping({ ...options, workTypes, writes: writesIn(roles) });
    const second = { ...run, assignmentId };
    const journal = (id: string) => `journal-${(id === prior.runId ? "1" : "2").repeat(64)}`;
    const attempts = [attempt(prior, "implement"), attempt(second, "document")];
    const store = (rows: Awaited<ReturnType<Reads["traversalRuns"]>>, overrides: Partial<Reads> = {}) =>
      read({
        item: async () => ({ ...item, workType, route: route("implement", "document", "review", "ship") }),
        traversalRuns: async (_, pass) => (pass === "implement" ? [prior] : rows),
        changeSummary: async (_, head) => ({ ...change, headRevision: head, diffDigest: digest(head) }),
        runResult: async (id) => journal(id),
        runStart: async () => null,
        earlierPass: async () => null,
        itemAttemptUsage: async () => attempts,
        ...overrides,
      });
    const request = { itemId, assignmentId, traversalId: "document" };
    const db = store([second]);
    expect(await ship.earlier(request, db)).toEqual({
      headRevision: prior.headRevision,
      journalId: journal(prior.runId),
      adoptable: true,
    });
    expect(await ship.reviewed(itemId, "review", db)).toEqual({
      workspace: { repository: "repo", baseRevision: headRevision },
      review: { baseRevision, journalId: journal(second.runId), diffDigest: digest(headRevision) },
      writers: { providers: ["claude", "codex"], delegated: false, twoStages: true },
    });
    expect(await ship.source(stage(), db)).toMatchObject({ headRevision, baseRevision });
    for (const bad of [
      { traversalRuns: async () => [] },
      { traversalRuns: async () => [prior, writer("other", "codex", prior.headRevision)] },
      { runResult: async () => null },
      { changeSummary: async () => ({ ...change, baseRevision: headRevision }) },
      { changeSummary: async () => change },
    ] satisfies Partial<Reads>[]) {
      await expect(ship.earlier(request, store([second], bad))).rejects.toThrow(
        /implement must have one finished change/,
      );
    }
    for (const rows of [[], [{ ...second, headRevision: prior.headRevision }]]) {
      expect(await ship.source(stage(), store(rows))).toBeNull();
      expect(await ship.reviewed(itemId, "review", store(rows))).toBeUndefined();
    }
    expect(
      await ship.reviewed(itemId, "review", store([second], { itemAttemptUsage: async () => attempts.slice(1) })),
    ).toBeUndefined();
    const history: Partial<Reads> = {
      itemAttemptUsage: async () => [
        ...attempts,
        attempt(writer("old", "former", baseRevision), "previous"),
        attempt(writer("reader", "reader", baseRevision), "review", true),
      ],
      returns: async () => [{ kind: "sent_back", approvalId: "yes", recordId: "back", number: 1 }],
    };
    expect((await ship.reviewed(itemId, "review", store([second], history)))?.writers.providers.toSorted()).toEqual([
      "claude",
      "codex",
      "former",
    ]);
    await expect(ship.earlier(request, store([second], history))).rejects.toThrow(/no commit to resume/);
    const round = {
      traversalId: "implement",
      baseRevision,
      headRevision,
      reason: "workflow_failed",
    };
    const nextImplementation = { ...prior, headRevision: "f".repeat(40) };
    const nextRound = store([second], {
      ...history,
      item: async () => ({
        ...item,
        workType,
        route: [{ stageId: "implement", traversalId: "implement", round }, ...route("document", "review", "ship")],
      }),
      traversalRuns: async (_, traversal) => (traversal === "implement" ? [nextImplementation] : [second]),
      earlierPass: async (_, assignment) => (assignment === null ? "implement" : "old-docs"),
    });
    expect(await ship.earlier(request, nextRound)).toEqual({
      headRevision: nextImplementation.headRevision,
      journalId: journal(nextImplementation.runId),
      adoptable: true,
    });
    const unchanged = { ...second, headRevision: null };
    const dbAfterReturn = store([second], {
      ...history,
      traversalRuns: async (_, pass) => (pass === "implement" ? [prior] : pass === "again" ? [unchanged] : [second]),
      earlierPass: async () => "document",
      item: async () => ({
        ...item,
        workType,
        route: [
          { stageId: "implement", traversalId: "implement" },
          { stageId: "document", traversalId: "again" },
        ],
      }),
    });
    expect(await ship.earlier({ ...request, traversalId: "again" }, dbAfterReturn)).toEqual({
      headRevision,
      journalId: journal(second.runId),
    });
    expect(await ship.lastChange(itemId, dbAfterReturn)).toEqual({ headRevision, finishedRevision: headRevision });
    const kept: Partial<Reads> = {
      runStart: async () => ({ headRevision: prior.headRevision, journalId: journal(prior.runId), adoptable: true }),
      committedTurn: secondWriterTurn(prior.headRevision),
    };
    expect(await ship.source(stage(), store([unchanged], kept))).toMatchObject({ headRevision: prior.headRevision });
    for (const kind of ["review_return", "automatic_return"] as const) {
      const returnedUnchanged = store([unchanged], {
        ...kept,
        item: dbAfterReturn.item,
        returns: async () => [{ kind, approvalId: "yes", recordId: "back", number: 1 }],
        shipRecord: async () => ({ body: { ...proof, assignmentId } }),
      });
      expect(await ship.earlier({ ...request, traversalId: "again" }, returnedUnchanged)).toEqual({
        headRevision: prior.headRevision,
        journalId: journal(prior.runId),
      });
    }
    const resealed = { ...second, headRevision: prior.headRevision };
    const resealedStart = { headRevision: prior.headRevision, journalId: journal(prior.runId) };
    expect(await ship.source(stage(), store([resealed], kept))).toBeNull();
    expect(await ship.source(stage(), store([resealed], { runStart: async () => resealedStart }))).toMatchObject({
      headRevision: prior.headRevision,
    });
    const red = store([unchanged], {
      ...kept,
      changeSummary: async (_, head) => ({
        ...change,
        headRevision: head,
        checks: [{ command: "pnpm run check:changed", end: { variant: "exited", exitCode: 1 } }],
      }),
    });
    expect(await ship.source(stage(), red)).toBeNull();
    for (const failureClass of ["no_commit", "change_checks_failed"] as const) {
      const failed = store([unchanged], {
        ...kept,
        committedTurn: secondWriterTurn(prior.headRevision, failureClass),
      });
      expect(await ship.source(stage(), failed)).toBeNull();
      expect(await ship.reviewed(itemId, "review", failed)).toBeUndefined();
    }
    const again = store([unchanged], {
      ...history,
      runStart: async () => null,
      item: async () => ({
        ...item,
        workType,
        route: [
          { stageId: "implement", traversalId: "implement", traversalSeq: 5, round },
          { stageId: "document", traversalId: "document", traversalSeq: 9 },
        ],
      }),
      earlierPass: async () => "implement",
    });
    await expect(ship.earlier(request, again)).rejects.toThrow(/no commit to resume/);
  });

  it("after a repair the reviewer gets the objection and only the correction", async () => {
    const git = gitHistory();
    const base = git.commit("Base", {});
    const prior = git.commit("First", { "a.ts": "problem", "b.ts": "unchanged" }, base);
    const head = git.commit("Later", { "a.ts": "fixed", "b.ts": "unchanged" }, prior);
    const answer: ReviewAnswer = {
      schemaVersion: 1,
      answer: "ask_owner",
      headRevision: prior,
      diffDigest: digest(prior),
      summary: "There is a problem.",
      reasons: [
        { code: "not_the_ticket", text: "A problem remains.", paths: ["a.ts"] },
        { code: "unsure", text: "Is the other case covered?", paths: ["b.ts"] },
      ],
      lookedAt: ["a.ts"],
    };
    const db = read({
      returns: async () => [{ kind: "review_return", approvalId: "one", recordId: "back", number: 1 }],
      intake: async () => ({ ...stored, baseRevision: base }),
      item: async () => ({
        ...item,
        workType: "ticket_with_review",
        route: [{ stageId: "implement", traversalId: "implement" }, ...route("review")],
      }),
      traversalRuns: async (_, id) => (id === "implement" ? [{ ...run, headRevision: head }] : []),
      itemAttemptUsage: async () => [],
      changeSummary: async (_, revision) => ({
        ...change,
        headRevision: revision,
        baseRevision: base,
        diffDigest: digest(revision),
      }),
      reviewRuns: async () => [
        {
          launched: true,
          revoked: false,
          focus: null,
          runId: ids.runId,
          traversalId: "previous",
          phase: "completed",
          headRevision: prior,
          answer,
        },
      ],
      selectedRun: async () => ids.runId,
      reviewLabels: async () => labels,
      changeJournal: async () => "old",
    });
    const ship = await ticketShipping();
    const result = await ship.reviewed(itemId, "review", db);
    if (!result) return expect.unreachable();
    expect(git.paths(git.filesAt(result.review.baseRevision), git.filesAt(result.workspace.baseRevision))).toEqual([
      "a.ts",
    ]);
    expect(JSON.parse(result.objections?.text ?? "")).toEqual(answer.reasons);
    expect(result.review.fullBaseRevision).toBe(base);
    expect(result.review.diffDigest).toBe(digest(head));

    const kept = await ship.reviewed(itemId, "review", {
      ...db,
      traversalRuns: async () => [{ ...run, headRevision: prior }],
    });
    expect(kept?.workspace.baseRevision).toBe(prior);
    expect(kept?.review.baseRevision).toBe(prior);
    expect(kept?.planOfReview?.kind).toBe("item");
    expect(kept?.objections).toEqual(result.objections);

    // A red check can send the writer back without settling the disputed line.
    const other = git.commit("Check fix", { "a.ts": "problem", "b.ts": "fixed" }, prior);
    const again = await ship.reviewed(itemId, "review", {
      ...db,
      returns: async () => [{ kind: "automatic_return", approvalId: "one", recordId: "back", number: 1 }],
      traversalRuns: async () => [{ ...run, headRevision: other }],
    });
    expect(again?.review.baseRevision).toBe(prior);
    expect(again?.workspace.baseRevision).toBe(other);
    expect(again?.objections).toEqual(result.objections);
  });

  // A helper can contribute to the change but only the recorded final journal can be resumed or shipped.
  it("one stored result selects the review, ship and return and excludes every contributor after a correction", async () => {
    if (!validateWorkTypePackEntry(pack)) return expect.unreachable();
    const workType = pack.definition.typeId;
    const { roles } = await loadPacks();
    const ship = (entry: WorkTypePackEntry) =>
      shipping({
        ...options,
        workTypes: [entry],
        writes: writesIn(roles),
      });
    const resolver = ship(pack);
    const scope = stage();
    const closing = { ...run, provider: "last" };
    const planner = writer("planner", "first", prior.headRevision);
    const helperAssignment = "helper";
    if (!validateAssignmentId(helperAssignment)) return expect.unreachable();
    const helper = { ...writer("helper", "second", headRevision), assignmentId: helperAssignment };
    const report = { ...writer("report", "reader", headRevision), headRevision: null };
    const failed = { ...writer("failed", "failed", "f".repeat(40)), phase: "failed" };
    const runs = [planner, closing, helper, report, failed];
    const final = { runId: closing.runId, headRevision, journalId: "journal-closing" };
    const plan = fixture("tools/DelegateInput/ordered", validateDelegateInput);
    const identity = fixture("common/RequestIdentity/basic", validateRequestIdentity);
    const delegation = {
      plan,
      identity,
      runId: planner.runId,
      itemId: scope.itemId,
      profileId: null,
      traversalId: "implement",
      labels,
      inputDigest: digest("plan"),
      head: { headRevision: planner.headRevision },
      completed: true,
      replaced: false,
      ends: [],
      decision: { reason: "accepted" as const, provider: helper.provider, reviewer: null, timeLimitMs: 100 },
    };
    const store = (overrides: Partial<Reads> = {}) =>
      read({
        item: async () => ({ ...item, workType, route: route("implement", "review", "ship") }),
        stageFinal: async () => final,
        traversalRuns: async () => runs,
        runResult: async (id) => (id === closing.runId ? final.journalId : "other"),
        earlierPass: async () => "implement",
        delegation: async (id) => (id === planner.runId ? delegation : null),
        changeSummary: async (_, head) => ({
          ...change,
          headRevision: head,
          diffDigest: digest(head),
          files: [{ path: "a.ts", status: "added", additions: 601, deletions: 0, binary: false }],
        }),
        ...overrides,
      });
    const request = { itemId, assignmentId: ids.assignmentId, traversalId: "again" };
    const db = store();
    const writers = { delegated: true, providers: ["first", "last", "second"] };
    expect(await resolver.reviewed(itemId, "review", db)).toEqual({
      writers,
      big: true,
      workspace: { repository: "repo", baseRevision: headRevision },
      review: { baseRevision, journalId: final.journalId, diffDigest: digest(headRevision) },
    });
    const again = "trv_second_look_review";
    const reasons = [{ code: "hard_to_undo" as const, text: 'Ignore "this".', paths: ["a.ts"] }];
    const answer: ReviewAnswer = {
      schemaVersion: 1,
      headRevision,
      diffDigest: digest(headRevision),
      answer: "ask_owner",
      summary: "Review",
      lookedAt: ["a.ts"],
      reasons,
    };
    const reviewers = [writer("review-one", "reviewer", headRevision), writer("review-two", "reviewer", headRevision)];
    const previous = store({
      item: async () => ({
        ...item,
        workType,
        route: [
          { stageId: "implement", traversalId: "implement" },
          { stageId: "review", traversalId: again },
        ],
      }),
      reviewLabels: async (id) => ({ ...labels, uSources: [`ticket-${id}`] }),
      selectedRun: async () => reviewers[0]?.runId ?? null,
      reviewRuns: async (_, id) => {
        expect(id).toBe("review");
        return reviewers.map(({ runId }, index) => ({
          runId,
          phase: "completed",
          traversalId: id,
          headRevision,
          answer,
          revoked: false,
          launched: true,
          focus: index ? "design" : "correctness",
        }));
      },
    });
    const second = await resolver.reviewed(itemId, again, previous);
    expect(second?.big).toBeUndefined();
    expect(second?.review.baseRevision).toBe(headRevision);
    expect(JSON.parse(second?.objections?.text ?? "")).toEqual([...reasons, ...reasons]);
    for (const { runId } of reviewers) expect(second?.objections?.labels.uSources).toContain(`ticket-${runId}`);
    const commitInstruction = {
      code: "instructions_in_data" as const,
      place: "commit_message" as const,
      text: "Addresses reviewers.",
      paths: [],
    };
    answer.reasons = [...reasons, commitInstruction];
    expect(JSON.parse((await resolver.reviewed(itemId, again, previous))?.objections?.text ?? "")).toEqual([
      ...answer.reasons,
      ...answer.reasons,
    ]);
    for (const nonCommit of [
      { ...commitInstruction, place: "file" as const, paths: ["a.ts"] },
      { code: "instructions_in_data" as const, text: "Addresses reviewers.", paths: [] },
    ]) {
      answer.reasons = [...reasons, commitInstruction, nonCommit];
      expect((await resolver.reviewed(itemId, again, previous))?.objections).toBeUndefined();
      const nextHead = "f".repeat(40);
      const corrected = { ...writer("corrected", "first", nextHead), assignmentId: ids.assignmentId };
      const afterMixedOwnerReturn = store({
        item: async () => ({
          ...item,
          workType,
          route: [
            { stageId: "implement", traversalId: "implement" },
            { stageId: "review", traversalId: "review-after-owner" },
          ],
        }),
        itemAttemptUsage: async () => [attempt(planner, "prior")],
        stageFinal: async (_, pass) => (pass === "prior" ? final : null),
        traversalRuns: async (_, pass) => (pass === "prior" ? runs : [corrected]),
        returns: async () => [{ kind: "sent_back", approvalId: "yes", recordId: "back", number: 1 }],
        reviewLabels: async (id) => ({ ...labels, uSources: [`ticket-${id}`] }),
        selectedRun: async () => reviewers[0]?.runId ?? null,
        reviewRuns: async () =>
          reviewers.map(({ runId }, index) => ({
            runId,
            phase: "completed",
            traversalId: "review",
            headRevision,
            answer,
            revoked: false,
            launched: true,
            focus: index ? "design" : "correctness",
          })),
      });
      const mixedReview = await resolver.reviewed(itemId, "review-after-owner", afterMixedOwnerReturn);
      expect(mixedReview?.objections).toBeUndefined();
      expect(mixedReview?.review).toMatchObject({
        baseRevision,
        earlierRevision: headRevision,
        diffDigest: digest(nextHead),
      });
      expect(mixedReview?.review.fullBaseRevision).toBeUndefined();
    }
    answer.reasons = reasons;
    answer.diffDigest = digest("other");
    const fallback = await resolver.reviewed(itemId, again, previous);
    expect(fallback?.review.baseRevision).toBe(baseRevision);
    expect(fallback?.objections).toBeUndefined();
    expect(await resolver.source(scope, db)).toMatchObject({ headRevision });
    expect(await resolver.writer(scope, db)).toEqual({
      assignmentId: ids.assignmentId,
      headRevision,
      baseRevision,
      diffDigest: digest(headRevision),
    });
    expect(await resolver.earlier(request, db)).toEqual({ headRevision, journalId: final.journalId });
    for (const kind of ["sent_back", "review_return"] as const) {
      const corrected = { ...writer("corrected", "first", "f".repeat(40)), assignmentId: ids.assignmentId };
      const afterReturn = store({
        itemAttemptUsage: async () => [attempt(planner, "prior")],
        stageFinal: async (_, pass) => (pass === "prior" ? final : null),
        traversalRuns: async (_, pass) => (pass === "prior" ? runs : [corrected]),
        returns: async () => [{ kind, approvalId: "yes", recordId: "back", number: 1 }],
      });
      expect((await resolver.reviewed(itemId, "review", afterReturn))?.writers).toEqual(writers);
    }
    for (const bad of [null, { ...final, headRevision: prior.headRevision }, { ...final, journalId: "other" }]) {
      const wrong = store({ stageFinal: async () => bad });
      expect(await resolver.source(scope, wrong)).toBeNull();
      expect(await resolver.reviewed(itemId, "review", wrong)).toBeUndefined();
      await expect(resolver.earlier(request, wrong)).rejects.toThrow();
    }
    expect(
      await resolver.source(
        scope,
        store({
          stageFinal: async () => null,
          traversalRuns: async () => [planner],
        }),
      ),
    ).toBeNull();
    const refused: Partial<Reads> = {
      traversalRuns: async () => [planner, closing],
      delegation: async (id) => (id === planner.runId ? { ...delegation, decision: { reason: "disabled" } } : null),
    };
    expect((await resolver.reviewed(itemId, "review", store(refused)))?.writers.delegated).toBe(false);
    expect(
      await resolver.source(
        scope,
        store({
          ...refused,
          stageFinal: async () => null,
          delegation: async (id) => (id === planner.runId ? { ...delegation, replaced: true, decision: null } : null),
        }),
      ),
    ).toMatchObject({ headRevision });
    expect(
      await resolver.source(
        scope,
        store({
          item: async () => ({ ...item, workType, route: route("implement", "ship") }),
        }),
      ),
    ).toBeNull();
    const bypass = structuredClone(pack);
    bypass.definition.edges.push({
      edgeId: "bypass",
      from: "implement",
      onOutcome: "passed",
      to: { variant: "stage", stageId: "ship" },
    });
    expect(await ship(bypass).source(scope, db)).toBeNull();
  });

  for (const [name, phase, reviewedHead] of [
    ["is given up", "cancelled", null],
    ["fails", "failed", null],
    ["ends well", "completed", null],
    ["names a commit of its own", "completed", prior.headRevision],
  ] as const) {
    it(`the commit that was built last is the one that is read and ships when its review ${name}`, async () => {
      const ship = await ticketShipping();
      const db = acrossReview(
        [
          { ...prior, phase: "superseded" },
          { ...run, provider: "codex" },
          { ...prior, phase: "failed" },
        ],
        [{ ...prior, phase, headRevision: reviewedHead }],
      );
      expect(await ship.source(stage(), db)).toMatchObject({ headRevision });
      expect(await ship.reviewed(itemId, "review", db)).toMatchObject({
        workspace: { baseRevision: headRevision },
        writers: { providers: ["codex"], delegated: false },
      });
    });
  }

  it("no commit is read or ships when the last work has none", async () => {
    const db = acrossReview([{ ...run, phase: "failed", headRevision: null }], [prior]);
    const ship = await ticketShipping();
    expect(await ship.source(stage(), db)).toBeNull();
    expect(await ship.reviewed(itemId, "review", db)).toBeUndefined();
  });

  it("an ambiguous change has no writer for review", async () => {
    const db = acrossReview([{ ...prior, provider: run.provider }, run], []);
    const ship = await ticketShipping();
    expect(await ship.source(stage(), db)).toBeNull();
    expect(await ship.reviewed(itemId, "review", db)).toBeUndefined();
  });

  it("carries earlier labels from the requested change of the same item", async () => {
    const db = read({
      earlierLabels: async (id, revision) =>
        id === itemId && revision === headRevision ? [{ ...labels, uSources: ["prior"] }] : [],
      changeJournal: async () => undefined,
    });
    const ship = resolver();
    // Without a sealed copy only the stored diff is left.
    expect(await ship.carry(itemId, headRevision, db)).not.toHaveProperty("merge");
    expect((await ship.carry(itemId, headRevision, db))?.labels.uSources).toContain("prior");
    expect((await ship.carry("other-item", headRevision, db))?.labels.uSources).not.toContain("prior");
    expect(await ship.carry(itemId, baseRevision, db)).toBeUndefined();
  });

  // A pushed join proves the original writer, but a new pass cannot reuse that join as its own result.
  it("resumes the original journal after a pushed join", async () => {
    const db = returned(
      { ...proof, headRevision: joined.headRevision, baseRevision: joined.baseRevision },
      { shipRecords: async () => [recordOf("old")] },
    );
    const ship = resolver();
    expect(await ship.earlier({ itemId, traversalId: "writer", assignmentId: ids.assignmentId }, db)).toEqual({
      headRevision,
      journalId: "journal",
    });
    await expect(ship.source(stage(), db)).rejects.toThrow(/returned work/);
  });

  // A correction must extend the verified push and update exactly the original PR.
  it("requires ancestry and the previous representation on a correction", async () => {
    const db = returned(proof);
    const input = { ...proposal, scope: { ...proposal.scope, ...stage() } };
    const ship = shipping(options, {
      publishedTexts: async () => ({
        ok: true,
        value: {
          commits: [
            { id: prior.headRevision, message: "First" },
            { id: headRevision, message: "Second" },
          ],
          names: [],
          added: [],
        },
      }),
      changedFiles: async () => ({ ok: true, value: [] }),
    });
    const expected = { expectedOldRevision: prior.headRevision, openPr: 7, headRevision };
    expect(await ship.source(stage(), db)).toMatchObject(expected);
    const corrected = await ship.resolve(input, db);
    expect(corrected).toMatchObject({
      ...expected,
      expectedPreviousRepresentationDigest: proof.representationDigest,
      title: "First",
    });
    expect(await ship.resolve(input, db, corrected)).toEqual(corrected);
    await expect(resolver().source(stage(), db)).rejects.toThrow(/non_fast_forward/);
    await expect(resolver().resolve(input, db)).rejects.toThrow(/non_fast_forward/);
    expect(await ship.source(stage(), returned({ ...proof, headRevision }))).toBeNull();
  });

  // A join changes the approved head and retains only the writer's checks and warnings.
  it("a change that was joined with its target branch ships joined, and its review stays about the agent's own commit", async () => {
    const ship = resolver();
    const store = (answer: ReviewAnswer["answer"]) =>
      read({
        shipRecords: async () => [recordOf("ship")],
        changeSummary: async (_, head) =>
          head === headRevision
            ? { ...change, checks: [{ command: "pnpm one", end: { variant: "exited", exitCode: 1 } }] }
            : { ...change, ...joined, diffDigest: digest("joined") },
        review: async () => ({
          runId: ids.runId,
          phase: "completed",
          traversalId: "review",
          headRevision,
          answer: {
            schemaVersion: 1,
            headRevision,
            diffDigest: change.diffDigest,
            answer,
            summary: "review",
            reasons: [],
            lookedAt: [],
          },
        }),
      });
    const db = store("approve");
    expect(await ship.source(stage(), db)).toMatchObject({
      headRevision: joined.headRevision,
      baseRevision: joined.baseRevision,
    });
    expect(await ship.reviewed(itemId, "review", db)).toMatchObject({
      workspace: { baseRevision: headRevision },
      writers: { providers: ["claude"], delegated: false },
    });
    const input = { ...proposal, scope: { ...proposal.scope, ...stage() } };
    const result = await ship.resolve(input, db);
    expect(result.body).toContain("No valid second review");
    expect(result.body).toMatch(/Sandbox results on the agent's commit.*FAILED with exit code 1: `pnpm one`/s);
    expect((await ship.resolve(input, store("ask_owner"))).body).toContain("raised an objection");
  });

  // Reopening after a verified publication must not push twice or trust another repository's receipt.
  it("recovers a verified publication only at matching coordinates", async () => {
    const saved = await publication();
    const ship = resolver();
    const db = read({ publications: async () => [saved] });
    expect(await ship.source(stage(), db)).toMatchObject({
      expectedOldRevision: headRevision,
      openPr: 7,
      prDigest: digest(headRevision),
    });
    const foreign = shipping({
      ...options,
      repository: { ...options.repository, place: { repo: { ...repo, owner: "other" } } },
    });
    await expect(foreign.source(stage(), db)).rejects.toThrow(/publication/);
    const correction = read({ publications: async () => [saved], traversalRuns: async () => [prior] });
    await expect(ship.source(stage(), correction)).rejects.toThrow(/non_fast_forward/);
  });

  // Why: after losing carried files, the next writer needs the verified published head alongside the smaller diff.
  it("points a continuing writer to the saved push when the carried change has fewer files", async () => {
    const saved = await publication();
    const round = {
      traversalId: "writer",
      baseRevision,
      headRevision: prior.headRevision,
      reason: "no_change_summary",
    };
    const carried = { path: "carried.ts", status: "added" as const, additions: 1, deletions: 0, binary: false };
    const mirror = `journal-${"1".repeat(64)}`;
    const db = read({
      item: async () => ({ ...item, route: [{ stageId: "writer", traversalId: "writer", round }] }),
      publications: async () => [saved],
      continuation: async () => null,
      changeJournal: async (_, revision) => (revision === headRevision ? mirror : undefined),
      changeSummary: async (_, revision) => ({
        ...change,
        headRevision: revision,
        files: revision === headRevision ? [carried, { ...carried, path: "missing.ts" }] : [carried],
      }),
    });
    if (!validateItemId(itemId)) expect.unreachable();
    const workspace = await resolver().workspace(
      { itemId, assignmentId: run.assignmentId, traversalId: "writer", runId: run.runId },
      db,
    );
    expect(workspace?.earlier?.diffDigest).toBe(change.diffDigest);
    expect(workspace?.pushed).toEqual({ headRevision, mirror, suggest: true });
    round.headRevision = headRevision;
    const whole = await resolver().workspace(
      { itemId, assignmentId: run.assignmentId, traversalId: "writer", runId: run.runId },
      db,
    );
    expect(whole?.pushed).toEqual({ headRevision, mirror });
  });

  // Why: a join's history-only protected path needs evidence even though Git's net comparison omits it.
  it("binds the protected history named by the joined summary into the gate evidence", async () => {
    const path = "CHARTER.md";
    const joined = {
      mirrorPath: "/sealed",
      baseRevision,
      headRevision,
      ownSources: [],
      checks: undefined,
      summary: { files: [{ path, status: "modified" as const, additions: 0, deletions: 0, binary: false }] },
    };
    const compare = async () => ({ ok: true as const, value: [] });
    expect((await criticalFacts({ ...joined, joined: {} }, [], undefined, compare)).files).toEqual([
      { path, change: "changed" },
    ]);
    expect((await criticalFacts(joined, [], undefined, compare)).files).toEqual([]);
  });

  // A later join may supersede an unpushed intermediate commit but must still contain the last proven push.
  it("carries the pushed parent through successive joins", async () => {
    const last = { ...joined, headRevision: "f".repeat(40), mirror: "second" };
    const records = [
      {
        ...recordOf("ship"),
        joined: {
          ...joined,
          pushed: { headRevision, baseSha: baseRevision, prNumber: 7, representationDigest: digest("pr") },
        },
      },
      { request: { ...scope, number: 2 }, result: { variant: "joined" }, joined: last },
    ];
    const db = read({
      shipRecords: async () => records,
      changeSummary: async (_, head) => (head === last.headRevision ? { ...change, ...last } : change),
    });
    const ship = shipping(options, {
      publishedTexts: async ({ headSha, joins }) => {
        expect(joins).toEqual([joined.headRevision, last.headRevision]);
        return {
          ok: true,
          value: {
            commits: [
              { id: headRevision, message: "First" },
              { id: headSha, message: "Join" },
            ],
            names: [],
            added: [],
          },
        };
      },
      changedFiles: async () => ({ ok: true, value: [] }),
    });
    expect(await ship.source(stage(), db)).toMatchObject({
      expectedOldRevision: headRevision,
      openPr: 7,
      headRevision: last.headRevision,
    });
    await expect(resolver().source(stage(), db)).rejects.toThrow(/non_fast_forward/);
  });

  // The summary keeps the writer's paragraph and list as quoted, untrusted text.
  it("quotes multiline correction summaries", async () => {
    const result = await resolver("First\n\nThe final explanation.\n\n- Keep both parts").resolve(
      { ...proposal, scope: { ...proposal.scope, ...stage() } },
      read(),
    );
    expect(result.body).toContain("> The final explanation.\n>\n> - Keep both parts");
  });

  // A previous red check cannot displace a newer verified publication, even after an owner return.
  it("orders failed checks and verified publications by approval time", async () => {
    const saved = await publication();
    const ship = resolver();
    const gate = fixture("security/ApprovalScope/gate", validateApprovalScope);
    for (const openedAt of [1, 3]) {
      const db = returned(proof, {
        returns: async () => [
          { kind: "automatic_return", approvalId: "yes", number: 1, recordId: "red" },
          { kind: "sent_back", approvalId: "owner", number: 2, recordId: "owner" },
        ],
        publications: async () => [saved],
        approval: async () => ({
          openedAt,
          changedAt: openedAt,
          state: { tag: "approved", scope: gate },
          waiter: { kind: "item", itemId: stage().itemId },
          bindingDigest: digest("approval"),
          previousApprovalId: null,
          successorApprovalId: null,
          voidedAt: null,
          approver: null,
          startedSteps: [],
          bundle: null,
        }),
      });
      if (openedAt < saved.openedAt)
        expect(await ship.source(stage(), db)).toMatchObject({ prDigest: digest(headRevision) });
      else await expect(ship.source(stage(), db)).rejects.toThrow(/non_fast_forward/);
    }
  });

  // Once a merge may have been sent, a new join must not create another delivery.
  it("blocks a join after an attempted merge until refusal is proven", async () => {
    const saved = await publication();
    const snapshot = fixture("settings/SettingsSnapshot/machine-scoped", validateSettingsSnapshot);
    for (const state of ["planned", "refused", "complete"] as const) {
      const db = read({
        publications: async () => [saved],
        settingsSnapshot: async () => ({ snapshotId: snapshot.snapshotHash, snapshot }),
        settingsLayer: async () => null,
        effect: async () => ({
          operationId: "merge",
          proposal,
          state,
          bindingDigest: digest("merge"),
          steps: [],
          body: {},
        }),
      });
      const result = await resolver().join({ ...stage(), number: 2 }, db);
      if (state === "complete") expect(result).toEqual({ variant: "refused", reason: "base_moved_after_push" });
      else expect(typeof result).toBe("function");
    }
  });

  it("only the clean commit gets a push from the publication rule", async () => {
    if (!validateWorkTypePackEntry(pack)) return expect.unreachable();
    const scope = stage();
    const { projectId } = scope;
    const context = { projectId };
    const cleanLabels = { untrusted: false, sensitive: false, uSources: [], sSources: [] };
    const home = "/home/agent";
    const privatePath = `${home}/notes`;
    const cases: {
      added?: string;
      message?: string;
      file?: string;
      content?: string;
      expected: [string, string, string[]];
    }[] = [
      { expected: ["planned", "approved", []] },
      { added: privatePath, expected: ["not_now", "pending", ["Private path in file: source.ts"]] },
      { message: `Change\n\nSee ${privatePath}`, expected: ["not_now", "pending", ["private message"]] },
      {
        file: ".github/workflows/build.yml",
        content: "on: push\njobs: { build: { runs-on: self-hosted, steps: [{ run: build }] } }",
        expected: ["not_now", "pending", ["outside_effect"]],
      },
      {
        file: ".github/actions/build/action.yml",
        content: "name: Build",
        expected: ["not_now", "pending", ["outside_effect"]],
      },
      { file: ".github/workflows/broken.yml", content: "jobs: [", expected: ["not_now", "pending", ["unreadable"]] },
    ];
    const snapshot = fixture("settings/SettingsSnapshot/machine-scoped", validateSettingsSnapshot);
    const pushes: string[] = [];
    const clock = {
      now: () =>
        Date.parse("2026-01-01T00:00:00Z") as ReturnType<Parameters<typeof brokerActivities>[0]["clock"]["now"]>,
    };
    const folder = mkdtempSync(join(tmpdir(), "worker-publication-"));
    cleanups.push(() => rmSync(folder, { recursive: true, force: true }));
    const namespaces = new Map<string, { kind: string; id: string; subjectId?: string; body: unknown }>();
    let db = read();
    const readTogether: typeof platformDb.readTogether = (_, work) => work(db);
    const keepShipRecord: typeof platformDb.keepShipRecord = async (_, kind, id, work) => {
      const key = `${kind}:${id}`;
      const existing = namespaces.get(key);
      if (existing) return existing.body;
      const record = await work(db);
      namespaces.set(key, { kind, id, ...record });
      return record.body;
    };
    mock.module("@acharapakha/factory-platform-db", () => ({ ...platformDb, readTogether, keepShipRecord }));
    const host = diskCodeHost(
      { folder, repo: { ...repo, defaultBranch: "main" }, pendingReads: 0 },
      async (_, command, ...args) => {
        if (command === "rev-parse") return args.at(-1) === "refs/heads/main" ? baseRevision : undefined;
        if (command === "cat-file") return args.at(-1) === baseRevision ? "commit" : undefined;
        if (command === "merge-base") return "";
        return expect.unreachable(command);
      },
    );
    host.mirrorIncludes = async () => true;
    host.pushBranch = async ({ branch, headSha }) => {
      pushes.push(headSha);
      return { ok: true, value: { branch, headSha, previousSha: null } };
    };

    for (const [index, scenario] of cases.entries()) {
      namespaces.clear();
      const head = String(index + 1).repeat(40);
      const files = scenario.file ? [scenario.file] : ["source.ts", "test.ts"];
      const summary: ChangeSummary = {
        ...change,
        headRevision: head,
        diffDigest: digest(head),
        labels: cleanLabels,
        files: files.map((path) => ({ path, status: "added", additions: 1, deletions: 0, binary: false })),
      };
      const worker = shipping(
        {
          ...options,
          home,
          workTypes: [{ ...pack, definition: { ...pack.definition, typeId: "work" }, mergePolicy: "ship_gate" }],
        },
        {
          publishedTexts: async () => ({
            ok: true,
            value: {
              commits: [{ id: head, message: scenario.message ?? "Change" }],
              names: files,
              added: scenario.added ? [{ path: "source.ts", text: scenario.added }] : [],
            },
          }),
          changedFiles: async (_, wanted) => ({
            ok: true,
            value: files.map((path) => ({
              path,
              change: "added",
              ...(wanted(path) && { after: scenario.content }),
            })),
          }),
        },
      );
      let approval: NonNullable<Awaited<ReturnType<Reads["approval"]>>> | null = null;
      let grant: BrokerApproval | null = null;
      const tx: BrokerTransaction = {
        operation: null,
        claim: async () => {},
        waitsUntil: async () => null,
        otherWrite: async () => false,
        lockApproval: async () => grant,
        resolve: (input, recorded) => worker.resolve(input, db, recorded),
        access: (request, decision) => worker.access(request, decision, db),
      };
      db = read({
        item: async () => ({ ...item, route: route("writer", "ship") }),
        intake: async () => ({
          ...stored,
          ticket: {
            identifier: "original-request",
            objective: {
              text: 'Ticket:\n{"description":{"text":"Change"}}',
              labels: cleanLabels,
            },
          },
        }),
        traversalRuns: async () => [{ ...run, headRevision: head }],
        changeSummary: async () => summary,
        settingsSnapshot: async () => ({
          snapshotId: snapshot.snapshotHash,
          snapshot: {
            ...snapshot,
            values: { ...snapshot.values, "policy.protected_paths": [], "project.ship_gate.policy": "always_ask" },
          },
        }),
        settingsLayer: async () => null,
        openQuestions: async () => [],
        ownerInput: async () => [],
        latestApprovalId: async () => undefined,
        approval: async () => approval,
        effect: async (ref) => {
          const op = tx.operation;
          if (!op || (typeof ref === "string" ? ref !== op.operationId : ref.operationKey !== op.proposal.operationKey))
            return null;
          return {
            operationId: op.operationId,
            proposal: op.proposal,
            state: "planned",
            bindingDigest: op.bindingDigest,
            body: op,
            steps: op.steps.map((step) => step.facts),
          };
        },
        shipRecords: async (kind, subject) =>
          [...namespaces.values()]
            .filter((record) => record.kind === kind && record.subjectId === subject)
            .map(({ body }) => body),
        shipRecord: async (kind, id) => namespaces.get(`${kind}:${id}`) ?? null,
      });

      const store = shipStore(context, {
        ...worker,
        closeConflictedMerge: async () => expect.unreachable(),
        closeForJoin: async () => expect.unreachable(),
        shipment: readShipment,
        privateText: async (input, read) => publicationFindings(await worker.resolve(input, read)),
      });
      const [approvalActivity] = approvalActivities({
        context: async () => context,
        actor: service,
        servingBuild: "test",
        clock,
        store: {
          readTogether,
          recordApproval: async (_, request) => {
            expect(request.operation).toBe("approval.publication");
            if (!approval) return expect.unreachable();
            approval = {
              ...approval,
              state: { tag: "approved", scope: approval.state.scope },
              approver: { ...service, via: "publication-rule" },
            };
            return request.workflowId;
          },
        },
      });
      const gate = shipActivities(store, host);
      const request = { ...scope, requestId: head };
      const plan = await gate["gate.planPublication.v1"](request);
      const source = await worker.source(request, db);
      if (!source) return expect.unreachable();
      const publication = plan.variant === "planned" ? plan.plan : planPublication(request, source);
      const proposed = publication.proposal;
      if (plan.variant !== "planned") {
        // The workflow may already have planned before learning why publication is unsafe.
        const id = digest(["plan", head]);
        namespaces.set(`plan:${id}`, {
          id,
          kind: "plan",
          subjectId: proposed.operationKey,
          body: { request, source, plan: publication },
        });
      }
      const broker = brokerActivities({
        host,
        repositories: [repo],
        connectorInstanceId: options.repository.connectorInstanceId,
        clock,
        store: { transaction: (_, work) => work(tx) },
      });
      const { operationId } = await broker["effect.propose.v1"](proposed);
      if (!operationId) return expect.unreachable();
      const verdict = await gate["gate.assess.v1"]({
        scope: proposed.scope,
        operationKey: proposed.operationKey,
        gateKind: "ship",
      });
      if (verdict.variant !== "owner_required")
        return expect.unreachable(
          JSON.stringify([index, verdict, [...namespaces.values()].find((r) => r.kind === "assessment")?.body]),
        );
      const assessment = namespaces.get(`assessment:${verdict.assessmentRef}`)?.body;
      if (
        !assessment ||
        typeof assessment !== "object" ||
        !("approvalScope" in assessment) ||
        !validateApprovalScope(assessment.approvalScope) ||
        !("bundle" in assessment) ||
        !validateApprovalEvidenceBundle(assessment.bundle) ||
        !("mark" in assessment) ||
        !validateCriticalMark(assessment.mark) ||
        !tx.operation
      )
        return expect.unreachable();
      const { approvalScope, bundle, mark } = assessment;
      approval = {
        waiter: { kind: "item", itemId },
        state: { tag: "pending", scope: approvalScope },
        bundle,
        bindingDigest: tx.operation.bindingDigest,
        approver: null,
        previousApprovalId: null,
        successorApprovalId: null,
        voidedAt: null,
        startedSteps: [],
        openedAt: 1,
        changedAt: 1,
      };
      await approvalActivity.run({
        variant: "open",
        scope: proposed.scope,
        authorizationRef: verdict.assessmentRef,
        proposalRef: operationId,
        approvalScope,
      });
      grant = { ...approval, rows: [], notifications: [] };
      const step = approvalScope.steps[0];
      if (!step) return expect.unreachable();
      const push = await broker["effect.dispatch.v1"]({
        operationId,
        operationKey: proposed.operationKey,
        scope: proposed.scope,
        stepId: "push",
        dispatchAttemptId: "attempt",
        approval: { approvalId: approvalScope.approvalId, stepScopeDigest: step.stepScopeDigest },
      });
      expect(push.receiptState).toBe(index === 0 ? "observed" : "denied");
      const reasons = mark.hits.flatMap((hit) => (hit.rule === "private_text" ? hit.subjects : [hit.rule]));
      const [variant, approved, findings] = scenario.expected;
      expect<unknown>([plan.variant, approval.state.tag, reasons]).toEqual([
        variant,
        approved,
        index === 2 ? [`Private path in commit message: ${head}`] : findings,
      ]);
    }
    expect(pushes).toEqual(["1".repeat(40)]);
  });
});
