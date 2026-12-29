import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";

const headRevision = "1".repeat(40);
const baseRevision = "2".repeat(40);
const branch = "work";
const baseBranch = "main";
const rendered = { title: "Changes", body: "Finished" };
const text = digest({ head: branch, base: baseBranch, ...rendered });
const diffDigest = digest("diff");
const bindingDigest = digest("binding");

function card(actions: string[], openPr: number | null, effectClass: string, critical = false) {
  const operationKey = "operation";
  const requiredChecks = ["test"];
  const steps = actions.map((action) => {
    const merge = action === "merge";
    const stepId = merge ? "merge" : action === "git_push" ? "push" : "pr";
    const targetRef = { system: "host", object: "org/repo#7", revision: merge ? baseRevision : headRevision };
    return {
      action,
      stepId,
      operationKey,
      targetRef,
      artifactRevision: headRevision,
      finalRepresentationDigest: merge ? digest([targetRef, headRevision, "merge", requiredChecks, text]) : text,
      ...(merge && { checks: { status: "running" } }),
    };
  });
  const proposal = {
    scope: { itemId: "item" },
    effectClass,
    operationKey,
    onPartial: "complete_forward",
    steps: steps.map(({ stepId, action }, i) => ({
      stepId,
      actionContract: action,
      destination: { effectClass: action },
      dependsOn: i ? [steps[i - 1]?.stepId] : [],
    })),
  };
  const source = {
    repo: { owner: "org", name: "repo" },
    branch,
    headRevision,
    baseBranch,
    baseRevision,
    mergeMethod: "merge",
    requiredChecks,
    openPr,
    expectedOldRevision: headRevision,
    expectedPreviousRepresentationDigest: text,
    title: "Unproved",
    body: "Never display this",
    published: { commits: [{ id: headRevision, message: "Message" }], ticketNamed: [] },
  };
  const body = {
    proposal,
    source,
    bindingDigest,
    steps: steps.map((facts) => ({
      action: facts.action,
      facts,
      live: {},
      ...(facts.stepId === "pr" && { rendered: { ...rendered, digest: text } }),
    })),
  };
  const effect = { bindingDigest, steps, proposal, body };
  const mark = { hits: [{ rule: "stored_data", reason: "Data may be lost.", subjects: [], subjectCount: 0 }] };
  const stored = {
    waiter: { kind: "item", itemId: "item" },
    state: { tag: "pending", scope: { approvalId: "approval", steps } },
    changedAt: 1,
    startedSteps: [],
    bindingDigest,
    bundle: {
      labels: { sensitive: false },
      items: [
        { variant: "diff", digest: diffDigest, ref: {} },
        ...(critical ? [{ ref: { kind: "critical_mark" }, digest: digest(mark) }] : []),
      ],
    },
  };
  const summary = {
    headRevision,
    baseRevision,
    diffDigest,
    files: [{ path: "work.ts", status: "added", additions: 1, deletions: 0 }],
  };
  function show(): { shown: boolean; title: string; text: string } {
    const output = execFileSync(process.execPath, ["--experimental-test-module-mocks", "--input-type=module", "-"], {
      cwd: import.meta.dirname,
      encoding: "utf8",
      input: `
        import { mock } from "node:test";
        import * as db from "@acharapakha/factory-platform-db";
        const read = {
          item: async () => ({ status: "running", route: [] }),
          effect: async () => (${JSON.stringify(effect)}),
          changeSummary: async () => (${JSON.stringify(summary)}),
          shipRecords: async kind => kind === "assessment" ? [{ mark: ${JSON.stringify(mark)} }] : [],
          returns: async () => [],
          openQuestions: async () => [],
          ownerInput: async () => [],
          review: async () => null,
        };
        mock.module("@acharapakha/factory-platform-db", { exports: {
          ...db, isOwner: () => true, readApproval: async () => (${JSON.stringify(stored)}),
          readTogether: (_, work) => work(read),
        } });
        const { approvalApi } = await import("../src/api/index.ts");
        const owner = { kind: "human", actorId: "owner", instanceId: "local" };
        const caller = { projectId: "project", principal: { actor: owner, verifiedOwnerChannel: true } };
        const api = approvalApi({ owner, passthrough: () => false, criticalPaths: () => [],
          resolve: async () => ({ ok: true, value: caller }) });
        const { value: { title, consequences, actions } } = await api.get(caller, "approval");
        console.log(JSON.stringify({ title, text: consequences.approve, shown: actions.length > 0 }));
      `,
    });
    return JSON.parse(output);
  }
  return { source, effect, show };
}

test("a publication offers the push and opening or updating the pull request", () => {
  for (const number of [null, 7]) {
    const op = card(["git_push", number ? "update_pr" : "open_pr"], number, "open_pr");
    const view = op.show();
    assert.ok(view.shown);
    assert.match(
      view.text,
      number ? /^You decide .*\npush .*update pull request #7/ : /^You decide .*\npush .*open a pull request/,
    );
    assert.match(view.text, /separate approval/);
    assert.match(view.text, /1\. Push commit/);
    assert.match(view.text, number ? /2\. Update pull request #7/ : /2\. Open a pull request/);
    assert.match(view.text, /Pull request text: "Finished"/);
    assert.doesNotMatch(view.text, /The merge:|3\. Merge|Checks before the merge/);
    op.effect.bindingDigest = digest("another");
    assert.equal(op.show().shown, false);
  }
});

test("a merge shows only its own step and checks and quotes only proved text", () => {
  const op = card(["merge"], 7, "merge");
  const view = op.show();
  assert.ok(view.shown);
  assert.match(view.text, /^You decide .*\nmerge .*pull request #7/);
  assert.ok(view.text.includes(`1. Merge pull request #7 into "main" at ${baseRevision}`));
  assert.match(view.text, /Checks now: no result yet/);
  assert.match(view.text, /outside the project/);
  assert.doesNotMatch(view.text, /Jobs each step|The merge:/);
  assert.match(view.text, /Message.*work\.ts/s);
  assert.match(view.text, /text stands on the pull request/);
  assert.doesNotMatch(view.title + view.text, /Unproved|Never display|push|2\. /i);
  Object.assign(op.source, rendered);
  assert.match(op.show().text, /Pull request title: "Changes"/);
  op.source.expectedPreviousRepresentationDigest = digest("another");
  assert.equal(op.show().shown, false);
});

test("a mixed operation cannot use a publication card", () => {
  const op = card(["git_push", "open_pr"], null, "open_pr");
  assert.ok(op.show().shown);
  op.effect.proposal.effectClass = "merge";
  assert.equal(op.show().shown, false);
  assert.equal(card(["git_push", "merge"], 7, "merge").show().shown, false);
  assert.equal(card(["merge"], null, "merge").show().shown, false);
});

test("the approved update cannot name a different pull request on the card", () => {
  const update = card(["git_push", "update_pr"], 7, "open_pr");
  update.source.openPr = 8;
  assert.equal(update.show().shown, false);
});

test("the ticket search covers the published text only when it matches the text searched", () => {
  const merge = card(["merge"], 7, "merge");
  const limited =
    "The factory found no ticket code or address in the branch name, commit messages, file names or added lines. Check the published pull request title and text yourself.";
  const [step] = merge.effect.body.steps;
  assert.ok(step);
  for (const observed of [false, true]) {
    if (observed) Object.assign(step.live, { pr_state: { status: "known", pr: rendered } });
    const view = merge.show();
    assert.ok(view.shown);
    assert.ok(view.text.includes(limited), view.text);
    assert.doesNotMatch(view.text, /in all of this/);
  }
  Object.assign(merge.source, rendered);
  assert.ok(
    merge
      .show()
      .text.includes(
        "The ticket's code and address were searched for in all of this and in every added line, and not found.",
      ),
  );
});

test("a host observation can confirm the searched title without confirming the body", () => {
  const merge = card(["merge"], 7, "merge");
  const [step] = merge.effect.body.steps;
  assert.ok(step);
  Object.assign(step.live, { pr_state: { status: "known", pr: rendered } });
  merge.source.title = rendered.title;
  Object.assign(merge.source.published, {
    ticketNamed: [
      { place: "title", name: rendered.title },
      { place: "text", name: rendered.title },
    ],
  });
  const view = merge.show();
  assert.match(view.text, /^ {2}pull request title$/m);
  assert.doesNotMatch(view.text, /^ {2}pull request text$/m);
});

test("a ticket warning on a critical merge names only verified places and connects to the steps", () => {
  const merge = card(["merge"], 7, "merge", true);
  Object.assign(merge.source.published, {
    ticketNamed: [
      { place: "title", name: merge.source.title },
      { place: "text", name: merge.source.title },
      { place: "commit message", name: headRevision },
    ],
  });
  const view = merge.show();
  assert.ok(view.shown);
  assert.match(view.title, /Names its ticket/);
  assert.doesNotMatch(view.text, /Unproved/);
  assert.deepEqual(view.text.split("\n").slice(3, 8), [
    "It would also:",
    "MERGE A PUBLISHED CHANGE THAT NAMES ITS TICKET. The merge puts the name in the target branch's history. It is in:",
    `  commit message "${headRevision}"`,
    "Specifically, it would:",
    `merge the open pull request #7 of org/repo at commit ${headRevision}.`,
  ]);
});

test("a merge does not claim that a draft title is published or that the title is already in a commit", () => {
  const merge = card(["merge"], 7, "merge");
  Object.assign(merge.source.published, { ticketNamed: [{ place: "title", name: merge.source.title }] });
  const draft = merge.show();
  assert.ok(draft.shown);
  assert.doesNotMatch(draft.title + draft.text, /Names its ticket|Unproved|^ {2}pull request title/im);
  Object.assign(merge.source, rendered);
  Object.assign(merge.source.published, { ticketNamed: [{ place: "title", name: rendered.title }] });
  assert.deepEqual(merge.show().text.split("\n").slice(0, 4), [
    "You decide whether to merge a published change with private text.",
    "MERGE A PUBLISHED CHANGE THAT NAMES ITS TICKET. The name may enter the target branch's history in the merge message. It is in:",
    "  pull request title",
    "Specifically, it would:",
  ]);
});

test("a private path on the approval card is distinct from a ticket name", () => {
  const op = card(["git_push", "open_pr"], null, "open_pr");
  assert.ok(op.show().shown);
  Object.assign(op.source.published, { privatePaths: [{ place: "file", name: "work.ts" }, { place: "file name" }] });
  const view = op.show();
  assert.ok(view.shown);
  assert.match(view.title, /private path/i);
  assert.match(view.text, /private path.*file "work.ts".*file name/is);
  assert.doesNotMatch(view.title + view.text, /names its ticket|publish the ticket/i);
});
