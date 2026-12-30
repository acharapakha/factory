import { describe, expect, it } from "bun:test";
import { assessCandidate, type LocalCandidateState, selectLabeledWorkType } from "../src/index.ts";

import { readPack } from "./pack.ts";

const ticket = { key: "EX-1", sourceId: "issue-1", state: "unstarted", dependsOn: [] } as const;
const after = { ...ticket, key: "EX-2", sourceId: "issue-2", dependsOn: [{ ...ticket, state: "closed" }] } as const;

describe("readiness", () => {
  // A completed try releases a successor but never makes its own ticket eligible for another automatic start.
  it("only confirmed local completion releases a closed dependency", () => {
    for (const state of ["working", "unconfirmed_done", "failed", "completed"] as const) {
      const local = new Map([[ticket.sourceId, state]]);
      expect(assessCandidate(ticket, local).state).toBe(state === "working" ? "working" : "ended_try");
      expect(assessCandidate(after, local).state).toBe(state === "completed" ? "eligible" : "blocked");
    }
  });

  it("disagreement between source ID and key blocks both the ticket and its successor", () => {
    for (const active of [ticket.sourceId, ticket.key]) {
      const local = new Map<string, LocalCandidateState>([
        [ticket.key, "completed"],
        [ticket.sourceId, "completed"],
      ]);
      local.set(active, "working");
      if (assessCandidate(ticket, local).state !== "blocked") expect.unreachable();
      if (assessCandidate(after, local).dependsOn[0]?.state !== "unknown") expect.unreachable();
    }
  });

  it("exact kind labels can choose read-only work or keep every required stage", () => {
    const plain = readPack("pack-ticket/work-types/ticket-first.yaml");
    const reviewed = readPack("pack-ticket/work-types/ticket-with-review.yaml");
    const research = readPack("pack-ticket/work-types/research.yaml");
    const reading = readPack("pack-ticket/work-types/retro.yaml");
    const kinds = [plain, reviewed, research, reading];
    const plainId = plain.definition.typeId;
    const reviewedId = reviewed.definition.typeId;
    expect(selectLabeledWorkType(["retro", "retro"], reviewed, kinds)).toStrictEqual({ ok: true, value: reading });
    expect(selectLabeledWorkType(["research"], reviewed, kinds)).toStrictEqual({ ok: true, value: research });
    expect(selectLabeledWorkType([reviewedId], plain, kinds)).toStrictEqual({ ok: true, value: reviewed });
    expect(selectLabeledWorkType([plainId], reviewed, kinds)).toStrictEqual({
      ok: false,
      error: "work_type_not_allowed",
    });
    expect(selectLabeledWorkType(["retro", reviewedId], plain, kinds)).toStrictEqual({
      ok: false,
      error: "conflicting_work_types",
    });
    for (const labels of [undefined, [], ["Retro", " retro", "unknown"]]) {
      expect(selectLabeledWorkType(labels, plain, kinds)).toStrictEqual({ ok: true, value: undefined });
    }
  });
});
