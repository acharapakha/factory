import assert from "node:assert/strict";
import { test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import { buildCard } from "../src/api/index.ts";

const headRevision = "1".repeat(40);
const baseRevision = "2".repeat(40);
const branch = "work";
const baseBranch = "main";
const rendered = { title: "Changes", body: "Finished" };
const text = digest({ head: branch, base: baseBranch, ...rendered });
const diffDigest = digest("diff");
const bindingDigest = digest("binding");

function card(actions: string[], openPr: number | null, effectClass: string) {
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
      live: { triggers_executor: { status: "known", triggeredJobs: [] } },
      ...(facts.stepId === "pr" && { rendered: { ...rendered, digest: text } }),
    })),
  };
  const effect = { bindingDigest, steps, proposal, body };
  const stored = {
    waiter: { itemId: "item" },
    state: { scope: { steps } },
    bindingDigest,
    bundle: { items: [{ variant: "diff", digest: diffDigest, ref: {} }] },
  };
  const read = {
    item: async () => ({ status: "running", route: [] }),
    effect: async () => effect,
    changeSummary: async () => ({ headRevision, baseRevision, diffDigest, files: [{ path: "work.ts" }] }),
    shipRecords: async () => [],
    returns: async () => [],
  };
  const show = () => buildCard(...([read, stored] as unknown as Parameters<typeof buildCard>));
  return { source, effect, show };
}

test("a publication offers the push and opening or updating the pull request", async () => {
  for (const number of [null, 7]) {
    const op = card(["git_push", number ? "update_pr" : "open_pr"], number, "open_pr");
    const view = await op.show();
    assert.ok(view.shown);
    assert.match(view.text, number ? /^push .*update pull request #7/ : /^push .*open a pull request/);
    assert.match(view.text, /separate approval/);
    assert.match(view.text, /1\. Push commit/);
    assert.match(view.text, number ? /2\. Update pull request #7/ : /2\. Open a pull request/);
    assert.match(view.text, /Pull request text: "Finished"/);
    assert.doesNotMatch(view.text, /The merge:|3\. Merge|Checks before the merge/);
    op.effect.bindingDigest = digest("another");
    assert.equal((await op.show()).shown, false);
  }
});

test("a merge shows only its own step and checks and quotes only proved text", async () => {
  const op = card(["merge"], 7, "merge");
  const view = await op.show();
  assert.ok(view.shown);
  assert.match(view.text, /^merge .*pull request #7/);
  assert.ok(view.text.includes(`1. Merge pull request #7 into "main" at ${baseRevision}`));
  assert.match(view.text, /Checks now: no result yet/);
  assert.match(view.text, /The merge: none/);
  assert.match(view.text, /Message.*work\.ts/s);
  assert.match(view.text, /text stands on the pull request/);
  assert.doesNotMatch(view.title + view.text, /Unproved|Never display|push|2\. /i);
  Object.assign(op.source, rendered);
  assert.match((await op.show()).text, /Pull request title: "Changes"/);
  op.source.expectedPreviousRepresentationDigest = digest("another");
  assert.equal((await op.show()).shown, false);
});

test("a mixed operation cannot use a publication card", async () => {
  const op = card(["git_push", "open_pr"], null, "open_pr");
  assert.ok((await op.show()).shown);
  op.effect.proposal.effectClass = "merge";
  assert.equal((await op.show()).shown, false);
  assert.equal((await card(["git_push", "merge"], 7, "merge").show()).shown, false);
  assert.equal((await card(["merge"], null, "merge").show()).shown, false);
});

test("the approved update cannot name a different pull request on the card", async () => {
  const update = card(["git_push", "update_pr"], 7, "open_pr");
  update.source.openPr = 8;
  assert.equal((await update.show()).shown, false);
});

test("a ticket warning on a merge cannot quote an unproved title", async () => {
  const merge = card(["merge"], 7, "merge");
  Object.assign(merge.source.published, { ticketNamed: [{ place: "title", name: merge.source.title }] });
  const view = await merge.show();
  assert.ok(view.shown);
  assert.match(view.title, /Names its ticket/);
  assert.doesNotMatch(view.text, /Unproved/);
});
