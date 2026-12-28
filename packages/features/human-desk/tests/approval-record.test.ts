import assert from "node:assert/strict";
import { test } from "node:test";
import { type ApprovalChange, approvalFact } from "../src/activities/index.ts";

const owner = { instanceId: "local", actorId: "owner", kind: "human" } as ApprovalChange["actor"];
const program = { ...owner, kind: "client", via: "helper" } as ApprovalChange["actor"];
const review = { ...owner, kind: "service", via: "agent-review" } as ApprovalChange["actor"];

const statement = (change: Partial<ApprovalChange>) => {
  const entry = approvalFact({
    approvalId: "a1",
    itemId: "i1",
    state: "approved",
    scopeDigest: "d1",
    labels: { untrusted: false, sensitive: false, uSources: [], sSources: [] },
    actor: owner,
    at: "2026-01-01T00:00:00.000Z",
    servingBuild: "test",
    causation: { variant: "root" } as ApprovalChange["causation"],
    labelCursor: 0,
    ...change,
  });
  assert.ok("body" in entry);
  return entry.body.statement;
};

const approved = "Approval a1 approved for d1";
const byProgram = (name: string) =>
  `, without the owner, by the program ${name} with its own login, because no rule calls the change critical`;

test("an approval by the review names the run that approved", () => {
  assert.equal(
    statement({ actor: review, reviewRunId: "run-7" }),
    `${approved}, without the owner, because the review run run-7 approved this exact version and no rule calls the change critical`,
  );
});

// The joined commit was never shown to the reviewer.
test("the fact distinguishes the reviewed commit from the one approved for shipping", () => {
  const join = { from: "before", headRevision: "after" };
  assert.equal(
    statement({ actor: review, reviewRunId: "run-7", join }),
    `${approved}, without the owner, because the review run run-7 approved commit before. The review counts for the joined commit after and no rule calls the change critical`,
  );
});

// The reviewer approved a commit. Only the gate named the rules.
test("a review of a critical change names its rules without claiming the reviewer checked them", () => {
  assert.equal(
    statement({ actor: review, reviewRunId: "run-7", reviewRules: ["mode_guard", "stored_data"] }),
    `${approved}, without the owner, because the review run run-7 approved this exact version, which these rules call critical: mode_guard, stored_data`,
  );
});

test("an approval by a program names the program", () => {
  assert.equal(statement({ actor: program }), `${approved}${byProgram("helper")}`);
});

test("an approval by the owner says how it was confirmed", () => {
  assert.equal(statement({ method: "totp" }), `${approved}, confirmed by a one-time code`);
  assert.equal(statement({}), approved);
});

test("nothing claims a review approval that is not known", () => {
  assert.equal(statement({ actor: review }), `${approved}${byProgram("agent-review")}`);
  assert.equal(
    statement({ actor: review, reviewRunId: "run-7", state: "sent_back" }),
    `Approval a1 sent back to the agent for d1${byProgram("agent-review")}`,
  );
});
