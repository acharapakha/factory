import { afterEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ChangeSummary,
  validateItemId,
  validateLaunchContent,
  validateSettingsSnapshot,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { readPublication } from "@acharapakha/factory-features/broker/activities";
import { repositoryPath } from "@acharapakha/factory-features/projects/api";
import { planPublication } from "@acharapakha/factory-features/ship/activities";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { shipping } from "../src/bindings/shipping.ts";
import { fixture, ids, proposal } from "./fixtures.ts";
import {
  attempt,
  baseRevision,
  change,
  headRevision,
  item,
  itemId,
  options,
  prior,
  read,
  resolver,
  run,
  stored,
} from "./shipping-fixture.ts";
import { gitHistory } from "./stand-ins/code-host-programs.ts";

it("starts the returned writer at the owner's exact head on its original base", async () => {
  const returned = { repository: "repo", baseRevision, headRevision, journalId: `returned-${"9".repeat(64)}` };
  if (!validateItemId(itemId)) expect.unreachable();
  const launch = await resolver().workspace(
    { itemId, traversalId: "writer", assignmentId: ids.assignmentId, runId: run.runId },
    read({
      intake: async () => ({ ...stored, ticket: { ...stored.ticket, returned } }),
      continuation: async () => null,
      earlierPass: async () => null,
    }),
  );
  expect(
    validateLaunchContent({
      workspace: launch,
      model: "test",
      effort: "medium",
      sandboxImageDigest: digest("image"),
      skills: [],
      rules: "Commit the returned work.",
    }),
  ).toBe(true);
  expect(launch).toStrictEqual({
    repository: "repo",
    baseRevision,
    start: { headRevision, journalId: `journal-${"9".repeat(64)}`, adoptable: false },
  });
});

function required<T>(value: T | null | undefined): T {
  if (value == null) return expect.unreachable("missing shipping result");
  return value;
}

function published(
  source: Awaited<ReturnType<ReturnType<typeof shipping>["resolve"]>>,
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

  expect(readPublication(body)).toBeDefined();
  return body;
}

describe("corrected change", () => {
  let root: string | undefined;
  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    root = undefined;
  });

  // A correction by a different provider must exclude both providers from review.
  it("a change that another provider corrected names both writers without helpers", async () => {
    const db = read({
      returns: async () => [{ kind: "sent_back", approvalId: "yes", recordId: "owner", number: 1 }],
      itemAttemptUsage: async () => [attempt(prior, "earlier")],
      traversalRuns: async (_, id) => (id === "earlier" ? [prior] : [run]),
    });
    const review = await resolver().reviewed(itemId, "review", db);
    expect(review?.writers.delegated).toBe(false);
    expect(review?.writers.providers.toSorted()).toEqual(["claude", "codex"]);
  });

  // Why: the finished run can have gone on from the files of the failed one, and nobody may review its own work.
  it("a failed run of the same assignment counts as a writer if it took a turn", async () => {
    const failed = { ...prior, phase: "failed", headRevision: null };
    const review = async (attempts: ReturnType<typeof attempt>[]) => {
      const db = read({
        itemAttemptUsage: async () => attempts,
        traversalRuns: async () => [failed, run],
      });
      return (await resolver().reviewed(itemId, "review", db))?.writers.providers.toSorted();
    };
    const finished = attempt(run, "implement");
    expect(await review([attempt(failed, "implement"), finished])).toEqual(["claude", "codex"]);
    expect(await review([finished])).toEqual([run.provider]);
  });

  it("a conflict resolved on the next round's base", async () => {
    const id = itemId;
    if (!validateItemId(id)) return expect.unreachable();
    const snapshot = fixture("settings/SettingsSnapshot/machine-scoped", validateSettingsSnapshot);
    const dataRoot = mkdtempSync(join(tmpdir(), "factory-round-conflict-"));
    root = dataRoot;
    const git = gitHistory();
    standInFor({ git: git.answer });
    const began = git.commit("Began", { ours: "0" });
    const original = git.commit("First", { ours: "1" }, began);
    const moved = git.commit("Main moved", { ours: "0", "main.yml": "main only" }, began);
    const clash = git.commit("Main clash", { ours: "other", "main.yml": "main only" }, moved);
    const corrected = git.commit("First", { ours: "1", "main.yml": "main only" }, clash);
    const journal = (revision: string) => `of-${revision}`;
    for (const revision of [original, corrected])
      git.directory(join(dataRoot, ids.projectId, "host", `${journal(revision)}.git`));
    git.directory(repositoryPath(dataRoot, ids.projectId, "repo"));

    let main = began;
    let head = original;
    let pass = "first";
    let writer = "writer";
    let round: { traversalId: string; baseRevision: string; headRevision: string; reason: string } | undefined;
    let earlierPass = "writer";
    let history: Awaited<ReturnType<ReturnType<typeof read>["returns"]>> = [];
    let records: Awaited<ReturnType<ReturnType<typeof read>["shipRecords"]>> = [];
    const publications: { body: ReturnType<typeof published>; openedAt: number }[] = [];
    const summary = (baseRevision: string, headRevision: string): ChangeSummary => ({
      ...change,
      baseRevision,
      headRevision,
      diffDigest: digest(headRevision),
    });
    const summaries = new Map([
      [original, summary(began, original)],
      [corrected, summary(clash, corrected)],
    ]);
    const ship = shipping({
      ...options,
      dataRoot,
      updateSource: async () => ({ ok: true, value: { repository: "repo", baseRevision: main } }),
      files: {
        put: async (projectId, bytes) => ({
          ok: true,
          value: { projectId, digest: digestBytes(bytes), size: bytes.length },
        }),
      },
      scanner: {
        scan: async (bytes) => ({
          ok: true,
          value: Buffer.from(bytes).includes("main only")
            ? [{ kind: "rule", rule: "foreign", startLine: 1, endLine: 1, startColumn: 1, endColumn: 1 }]
            : [],
        }),
      },
    });
    const db = read({
      intake: async () => ({ ...stored, baseRevision: began }),
      item: async () => ({
        ...item,
        route: [
          { stageId: "writer", traversalId: writer, ...(round && { round }) },
          { stageId: "ship", traversalId: pass },
        ],
      }),
      publications: async () => publications,
      returns: async () => history,
      shipRecords: async () => records,
      traversalRuns: async () => [{ ...run, headRevision: head }],
      runResult: async () => journal(head),
      changeJournal: async (_, revision) => journal(revision),
      changeSummary: async (_, revision) => summaries.get(revision) ?? null,
      earlierPass: async () => earlierPass,
      effect: async () => null,
      ownerInput: async () => [],
      settingsSnapshot: async () => ({ snapshotId: snapshot.snapshotHash, snapshot }),
      settingsLayer: async () => null,
    });
    const scope = () => ({ ...ids, itemId: id, traversalId: pass, stageId: "ship", requestId: pass });
    const resolve = () => ship.resolve({ ...proposal, scope: { ...proposal.scope, ...scope() } }, db);
    const plan = async () => planPublication(scope(), required(await ship.source(scope(), db))).proposal;
    const publish = async (result: Awaited<ReturnType<typeof resolve>>) => {
      publications.unshift({ body: published(result, await plan()), openedAt: publications.length + 1 });
    };
    const joinCurrent = async () => {
      const action = await ship.join({ ...scope(), number: 1 }, db);
      if (typeof action !== "function") return expect.unreachable("expected a join attempt");
      return action(undefined);
    };

    const first = await resolve();
    await publish(first);
    main = clash;
    expect(await joinCurrent()).toMatchObject({ variant: "refused", reason: "base_clash:ours" });
    const { headRevision: previous } = required(await ship.lastChange(itemId, db));
    expect(previous).toBe(first.headRevision);

    writer = "w2";
    pass = "ship2";
    head = corrected;
    round = { traversalId: writer, baseRevision: main, headRevision: previous, reason: "base_clash:ours" };
    history = [{ kind: "review_return", approvalId: "first-approval", number: 1, recordId: "review" }];
    earlierPass = writer;
    expect(await ship.earlier({ itemId, traversalId: "return", assignmentId: run.assignmentId }, db)).toEqual({
      headRevision: head,
      journalId: journal(head),
    });
    const made = await joinCurrent();
    if (made.variant !== "joined") return expect.unreachable(JSON.stringify(made));
    const { headRevision, baseRevision } = made.summary;
    summaries.set(headRevision, made.summary);
    records = [
      {
        writerTraversalId: writer,
        request: { traversalId: pass, number: 1 },
        result: { variant: "joined", headRevision, baseRevision },
        joined: { ...made, headRevision, baseRevision },
      },
    ];
    expect(made.summary.files.map(({ path }) => path)).toEqual(["ours"]);
    const correction = await resolve();
    expect(correction).toMatchObject({
      headRevision,
      expectedOldRevision: first.headRevision,
      openPr: 7,
      previousBaseSha: first.baseRevision,
      expectedPreviousRepresentationDigest: digest(first.headRevision),
      baseRevision: main,
      branch: first.branch,
      title: "First",
    });
    expect(correction.body).not.toMatch(/Join the updated/);
    expect(git.entry(headRevision).parents).toEqual([first.headRevision, main]);
    expect(git.paths(git.filesAt(main), git.filesAt(headRevision))).toEqual(["ours"]);
    expect(git.filesAt(headRevision).ours).toBe("1");
    expect(required(correction.published).commits.map(({ id }) => id)).not.toContain(head);
    expect((await plan()).steps.map(({ destination }) => destination.effectClass)).toEqual(["git_push", "update_pr"]);
    await publish(correction);
    expect((await resolve()).headRevision).toBe(correction.headRevision);
  });
});
