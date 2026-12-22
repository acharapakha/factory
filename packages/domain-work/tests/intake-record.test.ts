// The intake record machine through the package entry: a source event becomes exactly one item, or is
// refused clearly. Guards are computed from the evaluation the event carries.

import assert from "node:assert/strict";
import { test } from "node:test";
import { type IntakeEvent, type IntakeRecordRef, type IntakeState, intakeTransition } from "../src/index.ts";
import { itemId, projectId } from "./ids.ts";

const record: IntakeRecordRef = {
  projectId: projectId("p-1"),
  sourceConnectorId: "github-1",
  sourceObjectId: "issue-7",
};
const observed: IntakeState = { tag: "observed", record };

/** An evaluation in which nothing blocks admission. */
function evaluated(over: Partial<Omit<Extract<IntakeEvent, { type: "intake_evaluated" }>, "type">> = {}): IntakeEvent {
  return {
    type: "intake_evaluated",
    sourceInTrigger: true,
    publicationBarrierOpen: false,
    openBlockers: 0,
    projectSuspended: false,
    lineageDepth: 1,
    maxLineageDepth: 3,
    ...over,
  };
}

function step(state: IntakeState, event: IntakeEvent) {
  const result = intakeTransition(state, event);
  assert.ok(result.ok, `rejected ${event.type} in ${state.tag}`);
  return result.value;
}

// Why: the main path; a record that nothing blocks is admitted once, and the admission is recorded with
// the manifest and runtime it pins, so the item starts from a committed selection.
test("an unblocked record goes through admission selection to admitted", () => {
  const admitting = step(observed, evaluated());
  assert.deepEqual(admitting, { state: { tag: "admitting", record }, effects: [{ kind: "select_admission", record }] });
  const admitted = step(admitting.state, {
    type: "admission_selected",
    itemId: itemId("item-1"),
    itemManifestRef: "manifest-1",
    pinnedRuntimeRef: "runtime-1",
  });
  assert.equal(admitted.state.tag, "admitted");
  assert.deepEqual(admitted.effects, [
    {
      kind: "record_fact",
      fact: {
        fact: "item_admitted",
        record,
        itemId: itemId("item-1"),
        itemManifestRef: "manifest-1",
        pinnedRuntimeRef: "runtime-1",
      },
    },
  ]);
});

// Why: guard source_not_in_trigger (true); a source object that left the trigger state must not become work.
test("a source no longer in the trigger state is dismissed", () => {
  const next = step(observed, evaluated({ sourceInTrigger: false, publicationBarrierOpen: true }));
  assert.equal(next.state.tag, "dismissed");
  assert.deepEqual(next.effects, [
    { kind: "record_fact", fact: { fact: "intake_dismissed", record, reason: "source_not_in_trigger" } },
  ]);
});

// Why: guard barrier_or_blockers_open (true); a suspended project or an open barrier holds the record
// with its reason, so status can say why it waits.
test("a suspended project holds the record with that reason", () => {
  const next = step(observed, evaluated({ projectSuspended: true }));
  assert.deepEqual(next.state, { tag: "held", record, reason: "project_suspended" });
  assert.deepEqual(next.effects, [
    { kind: "record_fact", fact: { fact: "intake_held", record, reason: "project_suspended" } },
  ]);
});

// Why: guard depth_exceeded (true); a spawn past the lineage limit is refused and a check-in assesses it.
test("a record past the lineage depth limit is refused and assessed", () => {
  const next = step(observed, evaluated({ lineageDepth: 4, maxLineageDepth: 3 }));
  assert.deepEqual(next.state, { tag: "refused_depth", record, lineageDepth: 4, maxLineageDepth: 3 });
  assert.deepEqual(next.effects, [{ kind: "assess_checkin", record, reason: "depth_exceeded" }]);
});

// Why: guard guards_pass (true); a held record is admitted once nothing blocks it any more.
test("a held record is admitted when its blockers are gone", () => {
  const held: IntakeState = { tag: "held", record, reason: "blockers_open" };
  const next = step(held, evaluated());
  assert.deepEqual(next.state, { tag: "admitting", record });
});

// Why: guard guards_pass (false); a still-blocked record stays held with its first reason and nothing
// runs, rather than being refused as an invalid transition.
test("a held record that is still blocked stays held, reason kept", () => {
  const held: IntakeState = { tag: "held", record, reason: "publication_barrier" };
  const next = step(held, evaluated({ openBlockers: 2 }));
  assert.deepEqual(next, { state: held, effects: [] });
});

// Why: an invalid pack override blocks admission; the record waits for it to be valid again.
test("a blocked admission holds the record for an invalid override", () => {
  const next = step({ tag: "admitting", record }, { type: "admission_blocked" });
  assert.deepEqual(next.state, { tag: "held", record, reason: "invalid_override" });
});

// Why: a withdrawn source ends a held record instead of leaving it waiting forever.
test("a withdrawn source dismisses a held record", () => {
  const next = step({ tag: "held", record, reason: "blockers_open" }, { type: "source_withdrawn" });
  assert.equal(next.state.tag, "dismissed");
  assert.deepEqual(next.effects, [
    { kind: "record_fact", fact: { fact: "intake_dismissed", record, reason: "source_withdrawn" } },
  ]);
});

// Why: an admitted record is final; a replayed evaluation must fail clearly, never admit a second item.
test("an admitted record refuses another evaluation", () => {
  const admitted: IntakeState = {
    tag: "admitted",
    record,
    itemId: itemId("item-1"),
    itemManifestRef: "manifest-1",
    pinnedRuntimeRef: "runtime-1",
  };
  const event = evaluated();
  assert.deepEqual(intakeTransition(admitted, event), {
    ok: false,
    error: { rejected: "invalid_transition", state: admitted, event },
  });
});
