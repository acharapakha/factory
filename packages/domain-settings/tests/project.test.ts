// The project lifecycle through the package entry: setup, owner controls and the guarded archive.

import assert from "node:assert/strict";
import { test } from "node:test";
import { type ProjectEvent, type ProjectState, projectTransition } from "../src/index.ts";
import { accept, projectId, refusal } from "./fixtures.ts";

const P = projectId("00000000-0000-4000-8000-000000000001");
const ready = { proofFresh: true, versionMatches: true, outstanding: [] } as const;
const archive = (over: Partial<Extract<ProjectEvent, { type: "owner_archive_t3" }>> = {}): ProjectEvent => ({
  type: "owner_archive_t3",
  ...ready,
  ...over,
});
const archiveEffects = [
  { type: "retire_pending_enrollments", projectId: P },
  { type: "disable_selected_generations", projectId: P },
  { type: "consume_proof", projectId: P },
];

// Why: the main use case; a project is hidden until its isolation checks pass, can be paused and resumed by
// its owner, and is archived only once, atomically retiring what it selected.
test("a project is provisioned, suspended, resumed and archived", () => {
  let state: ProjectState = { tag: "provisioning", projectId: P };
  state = accept(projectTransition, state, { type: "all_scopes_self_checked" }).state;
  assert.equal(state.tag, "active");
  state = accept(projectTransition, state, { type: "owner_suspend" }).state;
  assert.equal(state.tag, "suspended");
  state = accept(projectTransition, state, { type: "owner_resume" }).state;
  assert.equal(state.tag, "active");
  const archived = accept(projectTransition, state, archive());
  assert.deepEqual(archived.state, { tag: "archived", projectId: P });
  assert.deepEqual(archived.effects, archiveEffects);
});

// Why: a failed isolation or identity check names its safe step, the same project can be retried, and the
// retry goes back to provisioning on the same row.
test("a failed setup check keeps its step and a retry returns to provisioning", () => {
  const failed = accept(
    projectTransition,
    { tag: "provisioning", projectId: P },
    { type: "self_check_failed", step: "nats_account" },
  );
  assert.deepEqual(failed.state, { tag: "provisioning_failed", projectId: P, step: "nats_account" });
  const retried = accept(projectTransition, failed.state, { type: "provision_retried" });
  assert.deepEqual(retried.state, { tag: "provisioning", projectId: P });
});

// Why: guard archive_ready, each condition alone. Busy work, a stale proof or a changed project version
// refuses the archive with no transition and no effect, and the rejection shows the outstanding work.
test("archive is refused while work is outstanding, the proof is stale or the version moved", () => {
  const active: ProjectState = { tag: "active", projectId: P };
  const busy = archive({ outstanding: ["run", "dispatch"] });
  assert.deepEqual(refusal(projectTransition, active, busy), {
    rejected: "invalid_transition",
    state: active,
    event: busy,
  });
  for (const event of [archive({ proofFresh: false }), archive({ versionMatches: false })]) {
    assert.equal(refusal(projectTransition, active, event)?.rejected, "invalid_transition");
  }
});

// Why: a project whose setup failed can be archived with the creation authority, from the failed state, so
// a failed scope is retired and never reassigned; the same guard applies there.
test("archive is accepted from every state that allows it and refused from the rest", () => {
  for (const tag of ["active", "suspended"] as const) {
    assert.equal(accept(projectTransition, { tag, projectId: P }, archive()).state.tag, "archived");
  }
  const failed: ProjectState = { tag: "provisioning_failed", projectId: P, step: "storage_root" };
  assert.equal(accept(projectTransition, failed, archive()).state.tag, "archived");
  assert.equal(
    refusal(projectTransition, failed, archive({ outstanding: ["provisioning"] }))?.rejected,
    "invalid_transition",
  );
  assert.equal(
    refusal(projectTransition, { tag: "provisioning", projectId: P }, archive())?.rejected,
    "invalid_transition",
  );
});

// Why: archived is final: a retry, a resume or a second archive is refused and changes nothing, so a terminal
// transition never fires twice.
test("an archived project accepts no event", () => {
  const archived: ProjectState = { tag: "archived", projectId: P };
  const events: readonly ProjectEvent[] = [
    { type: "provision_retried" },
    { type: "owner_resume" },
    { type: "owner_suspend" },
    { type: "all_scopes_self_checked" },
    archive(),
  ];
  for (const event of events) {
    assert.deepEqual(refusal(projectTransition, archived, event), {
      rejected: "invalid_transition",
      state: archived,
      event,
    });
  }
});
