// The follow-up machine through the package entry: a proposed follow-up starts only on the owner's
// decision, and a refused spawn ends it with its reason.

import { describe, expect, it } from "bun:test";
import { type FollowUpEvent, type FollowUpProposal, type FollowUpState, followUpTransition } from "../src/index.ts";
import { itemId } from "./ids.ts";

const proposal: FollowUpProposal = { sourceItemId: itemId("item-1"), workTypeId: "bug-fix", reasonRef: "finding-3" };
const proposed: FollowUpState = { tag: "proposed", proposal };

function step(state: FollowUpState, event: FollowUpEvent) {
  const result = followUpTransition(state, event);
  if (!result.ok) expect.unreachable(`rejected ${event.type} in ${state.tag}`);
  return result.value;
}

describe("follow up", () => {
  // Why: the accepted path; the owner's decision is cited and is what admits the linked item, which
  // then starts as its own item.
  it("an accepted follow-up admits a linked item that starts", () => {
    const authorized = step(proposed, { type: "owner_accepts", decisionRef: "decision-1" });
    expect(authorized.state).toStrictEqual({ tag: "authorized", proposal, decisionRef: "decision-1" });
    expect(authorized.effects).toStrictEqual([{ kind: "admit_linked", proposal, decisionRef: "decision-1" }]);
    const started = step(authorized.state, { type: "spawned", itemId: itemId("item-2") });
    expect(started).toStrictEqual({
      state: { tag: "started", proposal, decisionRef: "decision-1", itemId: itemId("item-2") },
      effects: [],
    });
  });

  // Why: a declined follow-up never becomes work and keeps the decision that declined it.
  it("a declined follow-up ends without admitting anything", () => {
    expect(step(proposed, { type: "owner_declines", decisionRef: "decision-2" })).toStrictEqual({
      state: { tag: "declined", proposal, decisionRef: "decision-2" },
      effects: [],
    });
  });

  // Why: an authorized spawn can still be refused (lineage depth, no edge); it ends with that reason
  // rather than waiting forever.
  it("a refused spawn ends the follow-up with its reason", () => {
    const authorized: FollowUpState = { tag: "authorized", proposal, decisionRef: "decision-1" };
    expect(step(authorized, { type: "spawn_refused", reason: "no_edge_for_spawn" }).state).toStrictEqual({
      tag: "refused",
      proposal,
      decisionRef: "decision-1",
      reason: "no_edge_for_spawn",
    });
  });

  // Why: only the owner's decision authorizes a follow-up; a spawn before it must fail clearly.
  it("a proposed follow-up refuses a spawn before the owner accepts", () => {
    const event: FollowUpEvent = { type: "spawned", itemId: itemId("item-2") };
    expect(followUpTransition(proposed, event)).toStrictEqual({
      ok: false,
      error: { rejected: "invalid_transition", state: proposed, event },
    });
  });
});
