import { describe, expect, it } from "bun:test";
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
  if (!("body" in entry)) expect.unreachable();
  return entry.body.statement;
};

const approved = "Approval a1 approved for d1";
const byProgram = (name: string) =>
  `, without the owner, by the program ${name} with its own login, because no rule calls the change critical`;

describe("approval record", () => {
  it("an approval by the review names the run that approved", () => {
    expect(statement({ actor: review, reviewRunId: "run-7" })).toBe(
      `${approved}, without the owner, because the review run run-7 approved this exact version and no rule calls the change critical`,
    );
  });

  it("explains why the writer and reviewer used the same provider", () => {
    expect(statement({ actor: review, reviewRunId: "run-7", sameProvider: true })).toContain(
      "The writer and reviewer used the same provider because it was the only one available to this project. The review ran in a separate read-only session.",
    );
  });

  // The reviewer approved a commit. Only the gate named the rules.
  it("a review of a critical change names its rules without claiming the reviewer checked them", () => {
    expect(statement({ actor: review, reviewRunId: "run-7", reviewRules: ["mode_guard", "stored_data"] })).toBe(
      `${approved}, without the owner, because the review run run-7 approved this exact version, which these rules call critical: mode_guard, stored_data`,
    );
  });

  it("an approval by a program names the program", () => {
    expect(statement({ actor: program })).toBe(`${approved}${byProgram("helper")}`);
  });

  it("an approval by the owner says how it was confirmed", () => {
    expect(statement({ method: "totp" })).toBe(`${approved}, confirmed by a one-time code`);
    expect(statement({})).toBe(approved);
  });

  it("nothing claims a review approval that is not known", () => {
    expect(statement({ actor: review })).toBe(`${approved}${byProgram("agent-review")}`);
    expect(statement({ actor: review, reviewRunId: "run-7", state: "sent_back" })).toBe(
      `Approval a1 sent back to the agent for d1${byProgram("agent-review")}`,
    );
  });

  it("only the service can attribute an approval to the publication rule", () => {
    const via = "publication-rule";
    expect(statement({ actor: { ...review, via } })).toBe(
      `${approved}, without the owner, because the publication rule allowed the push and the pull request. The merge still needs approval.`,
    );
    expect(statement({ actor: { ...program, via } })).toBe(`${approved}${byProgram(via)}`);
  });
});
