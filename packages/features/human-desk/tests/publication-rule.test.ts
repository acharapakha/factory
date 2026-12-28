import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import type { Reads } from "@acharapakha/factory-platform-db";
import { answerAutomatically } from "../src/activities/index.ts";
import { publicationApprovalHolds } from "../src/api/index.ts";

const publish = ["git_push", "open_pr"];

for (const [name, actions, rules, allowed] of [
  ["open", publish, [], true],
  ["old source without a path search", publish, [], false],
  ["changed binding", publish, [], false],
  ["update despite merge concerns", ["git_push", "update_pr"], ["sent_back", "owner_answer", "open_finding"], true],
  ["outside effect", publish, ["outside_effect"], false],
  ["withdrawal carried by the mark", publish, ["taken_back"], false],
  ["uncertain history", publish, ["earlier_answer_unknown"], false],
  ["sensitive", publish, [], false],
  ["revoked after approval", publish, [], false],
  ["missing bundle", publish, [], false],
  ["unreadable mark", publish, [], false],
  ["changed mark", publish, [], false],
  ["later question", publish, [], false],
  ["mixed", ["git_push", "merge"], [], false],
  ["merge", ["merge"], [], false],
  ["three steps", [...publish, "merge"], [], false],
  ["reversed", ["open_pr", "git_push"], [], false],
] as const) {
  test(`publication rule reads the stored scope and evidence for ${name}`, async () => {
    const mark = { hits: rules.map((rule) => ({ rule, reason: "Check.", subjects: ["change"], subjectCount: 1 })) };
    const published = { ticketNamed: [], ...(name !== "old source without a path search" && { privatePaths: [] }) };
    const read = {
      effect: async () => ({ bindingDigest: digest("binding"), body: { source: { published } } }),
      shipRecords: async () => [{ mark: name === "unreadable mark" ? {} : mark }],
      openQuestions: async () => (name === "later question" ? ["question"] : []),
    } as unknown as Reads;
    const sensitive = name === "sensitive";
    const stored = {
      bindingDigest: digest(name === "changed binding" ? "earlier" : "binding"),
      waiter: { kind: "item", itemId: "item" },
      state: {
        ...(name === "revoked after approval" ? { tag: "voided", cause: "revoked" } : { tag: "pending" }),
        scope: { kind: "gate", approvalId: "gate", steps: actions.map((action) => ({ action, operationKey: "op" })) },
      },
      bundle:
        name === "missing bundle"
          ? null
          : {
              labels: { untrusted: false, sensitive, uSources: [], sSources: sensitive ? ["private"] : [] },
              items: [{ ref: { kind: "critical_mark" }, digest: digest(name === "changed mark" ? "earlier" : mark) }],
            },
    } as unknown as NonNullable<Awaited<ReturnType<Reads["approval"]>>>;
    assert.equal(await publicationApprovalHolds(read, stored), allowed);
  });
}

test("a failed publication decision leaves the request pending even if reporting fails", async () => {
  const fail = async () => {
    throw new Error("unavailable");
  };
  const report = () => {
    throw new Error("offline");
  };
  let writes = 0;
  const store = async () => {
    writes++;
  };
  assert.equal(await answerAutomatically({ report }, "gate", "publication rule", fail, store), "failed");
  assert.equal(writes, 0);
  assert.equal(await answerAutomatically({ report }, "gate", "publication rule", async () => true, fail), "failed");
});

function withPendingApproval(check: string) {
  execFileSync(process.execPath, ["--experimental-test-module-mocks", "--input-type=module", "-"], {
    cwd: import.meta.dirname,
    input: `
      import assert from "node:assert/strict";
      import { mock } from "node:test";
      import { digest, approvalScopeDigest, stepScopeDigest } from "@acharapakha/factory-contracts/digest";
      import * as db from "@acharapakha/factory-platform-db";
      const scope = { projectId: "project", itemId: "item" };
      const mark = { hits: [] };
      const bundle = {
        labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
        items: [{ ref: { kind: "critical_mark" }, digest: digest(mark) }],
      };
      const stored = { state: { tag: "pending", scope: { kind: "gate", approvalId: "gate" } },
        waiter: { kind: "item", itemId: scope.itemId }, bundle };
      const calls = [];
      const read = {
        approval: async () => { calls.push("approval"); return stored; }, shipRecord: async () => null, effect: async () => null,
        item: async () => { calls.push("review"); return null; },
        shipRecords: async () => { calls.push("rule"); throw new Error("unavailable"); },
        openQuestions: async () => [],
      };
      mock.module("@acharapakha/factory-platform-db", { exports: {
        ...db, readApproval: async () => stored, readTogether: (_, work) => work(read),
        recordApproval: async (_, request) => { calls.push(request.operation); throw new Error("unknown outcome"); },
      } });
      ${check}
    `,
  });
}

test("the API refuses a program calling itself publication-rule before consulting program eligibility", () => {
  withPendingApproval(`
    const { approvalApi } = await import("../src/api/index.ts");
    const owner = { kind: "human", actorId: "owner", instanceId: "local" };
    const actor = { kind: "client", actorId: "client", instanceId: "local", onBehalfOf: "owner", via: "publication-rule" };
    const caller = { projectId: scope.projectId, principal: { actor, origin: "connector", verifiedOwnerChannel: false } };
    const api = approvalApi({ owner, passthrough: () => true, criticalPaths: () => [],
      resolve: async () => ({ ok: true, value: scope }) });
    const answer = await api.decide(caller, "gate", { commandId: "approve",
      payload: { decision: "approve", expectedDigest: digest("scope") } });
    assert.deepEqual(answer, { ok: false, error: "access_denied" });
    assert.deepEqual(calls, []);
  `);
});

test("only publication tries the rule and a failure waits for a repeat instead of asking the review", () => {
  withPendingApproval(`
    const { approvalActivities } = await import("../src/activities/index.ts");
    const [activity] = approvalActivities({ context: async () => scope, reviewApproval: { criticalPaths: [] },
      report: line => calls.push(line.includes("publication rule") ? "reported" : line) });
    const evidenceDigest = digest(bundle);
    async function request(actions) {
      const steps = actions.map(action => {
        const step = { operationKey: "op", stepId: action, action, targetRef: { system: "host", object: "repo", revision: "base" },
          audience: digest("audience"), finalRepresentationDigest: digest(action), artifactRevision: "head",
          conditions: action === "merge" ? [{ variant: "base_precondition", parameters: { base: "base" } },
            { variant: "ci_green", parameters: { head: "head" } }] : [],
          evidenceDigest, maximumInvocations: 1 };
        return { ...step, stepScopeDigest: stepScopeDigest(step) };
      });
      const gate = { approvalId: "gate", kind: "gate", riskTier: "T3", approverEligibilityRef: "owner",
        actorRef: { kind: "service", instanceId: "local", actorId: "worker" }, policyRevision: "one",
        evidenceRefs: [], evidenceDigest, steps };
      const approvalScope = { ...gate, scopeDigest: approvalScopeDigest(gate) };
      stored.state.scope = approvalScope;
      const ref = await activity.run({ variant: "open", scope, authorizationRef: "assessment", proposalRef: "op", approvalScope });
      assert.equal(ref.state, "pending");
      assert.deepEqual(calls.splice(0, 2), ["approval", "approval"]);
      return calls.splice(0);
    }
    const plan = ["git_push", "open_pr"];
    assert.deepEqual(await request(plan), ["rule", "reported"]);
    for (const actions of [["git_push", "merge"], ["merge"], [...plan, "merge"], ["open_pr", "git_push"]])
      assert.deepEqual(await request(actions), ["review"], actions.join(", "));
    read.shipRecords = async () => [{ mark }];
    stored.bindingDigest = digest("binding");
    read.effect = async () => ({ bindingDigest: stored.bindingDigest, body: { source: { published: { privatePaths: [] } } } });
    assert.deepEqual(await request(plan), ["approval.publication", "reported"]);
    assert.deepEqual(await request(plan), ["approval.publication", "reported"]);
  `);
});
