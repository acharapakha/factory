import { describe, expect, it } from "bun:test";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { digest } from "@acharapakha/factory-contracts/digest";

import { approvalApi } from "@acharapakha/factory-features/human-desk/api";
import type { Reads } from "@acharapakha/factory-platform-db";

const headRevision = "1".repeat(40);
const baseRevision = "2".repeat(40);
const branch = "work";
const baseBranch = "main";
const rendered = { title: "Changes", body: "Finished" };
const text = digest({ head: branch, base: baseBranch, ...rendered });
const diffDigest = digest("diff");
const bindingDigest = digest("binding");

function card(
  actions: string[],
  openPr: number | null,
  effectClass: string,
  critical = false,
  rule = "stored_data",
  more: { rule: string; reason: string; subjects: string[]; subjectCount: number }[] = [],
) {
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
  const reason = rule === "stored_data" ? "Data may be lost." : "You asked to see the next version yourself.";
  const mark = { hits: [{ rule, reason, subjects: [], subjectCount: 0 }, ...more] };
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
  async function show() {
    const read = {
      item: async () => ({ status: "running", route: [] }),
      effect: async () => effect,
      changeSummary: async () => summary,
      shipRecords: async (kind: string) => (kind === "assessment" ? [{ mark }] : []),
      returns: async () => (rule === "stored_data" ? [] : [{ kind: "sent_back" }]),
      ownerReturn: async () => "look",
      openQuestions: async () => [],
      ownerInput: async () => [],
      review: async () => null,
    } as unknown as Reads;
    const owner = { kind: "human", actorId: "owner", instanceId: "local" } as const;
    const projectId = "project";
    if (!validateProjectId(projectId)) expect.unreachable();
    const caller = {
      projectId,
      principal: {
        kind: "client",
        actor: owner,
        origin: "human",
        channel: "cli",
        verifiedOwnerChannel: true,
        principalScopeId: "owner",
        sessionId: "session",
        accountId: "owner",
        clientId: "cli",
      },
    } as const;
    const api = approvalApi({
      owner,
      passthrough: () => false,
      criticalPaths: () => [],
      approvalCode: () => true,
      stepUp: async () => null,
      servingBuild: "test",
      resolve: async () => ({ ok: true, value: { projectId } }),
      store: {
        isOwner: () => true,
        readApproval: async () => stored as unknown as Awaited<ReturnType<Reads["approval"]>>,
        readTogether: (_ctx, work) => work(read),
      },
    });
    const result = await api.get(caller, "approval");
    if (!result.ok) expect.unreachable(result.error);
    const { title, consequences, actions } = result.value;
    const judged = await api.readMark(caller, "approval");
    if (!judged.ok) expect.unreachable(judged.error);
    return { title, text: consequences.approve, shown: actions.length > 0, state: judged.value.state };
  }
  return { source, effect, show };
}

describe("card", () => {
  it("a publication offers the push and opening or updating the pull request", async () => {
    for (const number of [null, 7]) {
      const op = card(["git_push", number ? "update_pr" : "open_pr"], number, "open_pr");
      const view = await op.show();
      if (!view.shown) expect.unreachable();
      expect(view.text).toMatch(
        number ? /^You decide .*\npush .*update pull request #7/ : /^You decide .*\npush .*open a pull request/,
      );
      expect(view.text).toMatch(/separate approval/);
      expect(view.text).toMatch(/1\. Push commit/);
      expect(view.text).toMatch(number ? /2\. Update pull request #7/ : /2\. Open a pull request/);
      expect(view.text).toMatch(/Pull request text: "Finished"/);
      expect(view.text).not.toMatch(/The merge:|3\. Merge|Checks before the merge/);
      op.effect.bindingDigest = digest("another");
      if ((await op.show()).shown !== false) expect.unreachable();
    }
  });

  it("a merge shows only its own step and checks and quotes only proved text", async () => {
    const op = card(["merge"], 7, "merge");
    const view = await op.show();
    if (!view.shown) expect.unreachable();
    expect(view.text).toMatch(/^You decide .*\nmerge .*pull request #7/);
    if (!view.text.includes(`1. Merge pull request #7 into "main" at ${baseRevision}`)) expect.unreachable();
    expect(view.text).toMatch(/Checks now: no result yet/);
    expect(view.text).toMatch(/outside the project/);
    expect(view.text).not.toMatch(/Jobs each step|The merge:/);
    expect(view.text).toMatch(/Message.*work\.ts/s);
    expect(view.text).toMatch(/text stands on the pull request/);
    expect(view.title + view.text).not.toMatch(/Unproved|Never display|push|2\. /i);
    Object.assign(op.source, rendered);
    expect((await op.show()).text).toMatch(/Pull request title: "Changes"/);
    op.source.expectedPreviousRepresentationDigest = digest("another");
    if ((await op.show()).shown !== false) expect.unreachable();
  });

  it("a mixed operation cannot use a publication card", async () => {
    const op = card(["git_push", "open_pr"], null, "open_pr");
    if (!(await op.show()).shown) expect.unreachable();
    op.effect.proposal.effectClass = "merge";
    if ((await op.show()).shown !== false) expect.unreachable();
    if ((await card(["git_push", "merge"], 7, "merge").show()).shown !== false) expect.unreachable();
    if ((await card(["merge"], null, "merge").show()).shown !== false) expect.unreachable();
  });

  it("the approved update cannot name a different pull request on the card", async () => {
    const update = card(["git_push", "update_pr"], 7, "open_pr");
    update.source.openPr = 8;
    if ((await update.show()).shown !== false) expect.unreachable();
  });

  it("the ticket search covers the published text only when it matches the text searched", async () => {
    const merge = card(["merge"], 7, "merge");
    const limited =
      "The factory found no ticket code or address in the branch name, commit messages, file names or added lines. Check the published pull request title and text yourself.";
    const [step] = merge.effect.body.steps;
    if (!step) expect.unreachable();
    for (const observed of [false, true]) {
      if (observed) Object.assign(step.live, { pr_state: { status: "known", pr: rendered } });
      const view = await merge.show();
      if (!view.shown) expect.unreachable();
      if (!view.text.includes(limited)) expect.unreachable(view.text);
      expect(view.text).not.toMatch(/in all of this/);
    }
    Object.assign(merge.source, rendered);
    if (
      !(await merge.show()).text.includes(
        "The ticket's code and address were searched for in all of this and in every added line, and not found.",
      )
    )
      expect.unreachable();
  });

  it("a host observation can confirm the searched title without confirming the body", async () => {
    const merge = card(["merge"], 7, "merge");
    const [step] = merge.effect.body.steps;
    if (!step) expect.unreachable();
    Object.assign(step.live, { pr_state: { status: "known", pr: rendered } });
    merge.source.title = rendered.title;
    Object.assign(merge.source.published, {
      ticketNamed: [
        { place: "title", name: rendered.title },
        { place: "text", name: rendered.title },
      ],
    });
    const view = await merge.show();
    expect(view.text).toMatch(/^ {2}pull request title$/m);
    expect(view.text).not.toMatch(/^ {2}pull request text$/m);
  });

  it("a ticket warning on a critical merge names only verified places and connects to the steps", async () => {
    const merge = card(["merge"], 7, "merge", true);
    Object.assign(merge.source.published, {
      ticketNamed: [
        { place: "title", name: merge.source.title },
        { place: "text", name: merge.source.title },
        { place: "commit message", name: headRevision },
      ],
    });
    const view = await merge.show();
    if (!view.shown) expect.unreachable();
    expect(view.title).toMatch(/Names its ticket/);
    expect(view.text).not.toMatch(/Unproved/);
    expect(view.text.split("\n").slice(3, 8)).toStrictEqual([
      "It would also:",
      "MERGE A PUBLISHED CHANGE THAT NAMES ITS TICKET. The merge puts the name in the target branch's history. It is in:",
      `  commit message "${headRevision}"`,
      "Specifically, it would:",
      `merge the open pull request #7 of org/repo at commit ${headRevision}.`,
    ]);
  });

  // Why: the question is of the owner's own making and says nothing about the change.
  it("a version that the owner wants to see names this reason and is not called critical", async () => {
    const view = await card(["merge"], 7, "merge", true, "look_again").show();
    if (!view.shown) expect.unreachable();
    expect(view.state).toBe("not_critical");
    expect(view.text.split("\n").slice(0, 4)).toStrictEqual([
      "You decide on this version, because you asked to see it yourself.",
      "THIS WAITS FOR YOUR ANSWER.",
      "  owner look_again: You asked to see the next version yourself.",
      "It would also:",
    ]);
    expect(view.title + view.text).not.toMatch(/critical/i);
    expect((await card(["merge"], 7, "merge", true).show()).state).toBe("critical");
    // Neither a review that stopped nor its objection says that the change is hard to undo.
    for (const [rule, reason, subjects] of [
      ["missing_review", "The spending limit stopped the review of this change.", ["spend_limit"]],
      ["review_objection", "The reviewer asks you to look at this change.", ["not_the_ticket"]],
    ] as const) {
      const hit = { rule, reason, subjects: [...subjects], subjectCount: 1 };
      const asked = await card(["merge"], 7, "merge", true, "look_again", [hit]).show();
      expect(asked.state).toBe("not_critical");
      expect(asked.text).toContain(`check ${rule}: ${reason}`);
      expect(asked.title + asked.text).not.toMatch(/critical/i);
    }
  });

  it("a merge does not claim that a draft title is published or that the title is already in a commit", async () => {
    const merge = card(["merge"], 7, "merge");
    Object.assign(merge.source.published, { ticketNamed: [{ place: "title", name: merge.source.title }] });
    const draft = await merge.show();
    if (!draft.shown) expect.unreachable();
    expect(draft.title + draft.text).not.toMatch(/Names its ticket|Unproved|^ {2}pull request title/im);
    Object.assign(merge.source, rendered);
    Object.assign(merge.source.published, { ticketNamed: [{ place: "title", name: rendered.title }] });
    expect((await merge.show()).text.split("\n").slice(0, 4)).toStrictEqual([
      "You decide whether to merge a published change with private text.",
      "MERGE A PUBLISHED CHANGE THAT NAMES ITS TICKET. The name may enter the target branch's history in the merge message. It is in:",
      "  pull request title",
      "Specifically, it would:",
    ]);
  });

  it("a private path on the approval card is distinct from a ticket name", async () => {
    const op = card(["git_push", "open_pr"], null, "open_pr");
    if (!(await op.show()).shown) expect.unreachable();
    Object.assign(op.source.published, { privatePaths: [{ place: "file", name: "work.ts" }, { place: "file name" }] });
    const view = await op.show();
    if (!view.shown) expect.unreachable();
    expect(view.title).toMatch(/private path/i);
    expect(view.text).toMatch(/private path.*file "work.ts".*file name/is);
    expect(view.title + view.text).not.toMatch(/names its ticket|publish the ticket/i);
  });
});
