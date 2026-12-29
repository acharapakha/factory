// The project lifecycle through the package entry: setup, owner controls and the guarded archive.

import { describe, expect, it } from "bun:test";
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

describe("project", () => {
  // Why: the main use case; a project is hidden until its isolation checks pass, can be paused and resumed by
  // its owner, and is archived only once, atomically retiring what it selected.
  it("a project is provisioned, suspended, resumed and archived", () => {
    let state: ProjectState = { tag: "provisioning", projectId: P };
    state = accept(projectTransition, state, { type: "all_scopes_self_checked" }).state;
    if (state.tag !== "active") expect.unreachable();
    state = accept(projectTransition, state, { type: "owner_suspend" }).state;
    if (state.tag !== "suspended") expect.unreachable();
    state = accept(projectTransition, state, { type: "owner_resume" }).state;
    if (state.tag !== "active") expect.unreachable();
    const archived = accept(projectTransition, state, archive());
    expect(archived.state).toStrictEqual({ tag: "archived", projectId: P });
    expect<unknown>(archived.effects).toStrictEqual(archiveEffects);
  });

  // Why: a failed isolation or identity check names its safe step, the same project can be retried, and the
  // retry goes back to provisioning on the same row.
  it("a failed setup check keeps its step and a retry returns to provisioning", () => {
    const failed = accept(
      projectTransition,
      { tag: "provisioning", projectId: P },
      { type: "self_check_failed", step: "nats_account" },
    );
    expect(failed.state).toStrictEqual({ tag: "provisioning_failed", projectId: P, step: "nats_account" });
    const retried = accept(projectTransition, failed.state, { type: "provision_retried" });
    expect(retried.state).toStrictEqual({ tag: "provisioning", projectId: P });
  });

  // Why: guard archive_ready, each condition alone. Busy work, a stale proof or a changed project version
  // refuses the archive with no transition and no effect, and the rejection shows the outstanding work.
  it("archive is refused while work is outstanding, the proof is stale or the version moved", () => {
    const active: ProjectState = { tag: "active", projectId: P };
    const busy = archive({ outstanding: ["run", "dispatch"] });
    expect(refusal(projectTransition, active, busy)).toStrictEqual({
      rejected: "invalid_transition",
      state: active,
      event: busy,
    });
    for (const event of [archive({ proofFresh: false }), archive({ versionMatches: false })]) {
      if (refusal(projectTransition, active, event)?.rejected !== "invalid_transition") expect.unreachable();
    }
  });

  // Why: a project whose setup failed can be archived with the creation authority, from the failed state, so
  // a failed scope is retired and never reassigned; the same guard applies there.
  it("archive is accepted from every state that allows it and refused from the rest", () => {
    for (const tag of ["active", "suspended"] as const) {
      if (accept(projectTransition, { tag, projectId: P }, archive()).state.tag !== "archived") expect.unreachable();
    }
    const failed: ProjectState = { tag: "provisioning_failed", projectId: P, step: "storage_root" };
    if (accept(projectTransition, failed, archive()).state.tag !== "archived") expect.unreachable();
    if (
      refusal(projectTransition, failed, archive({ outstanding: ["provisioning"] }))?.rejected !== "invalid_transition"
    )
      expect.unreachable();
    if (refusal(projectTransition, { tag: "provisioning", projectId: P }, archive())?.rejected !== "invalid_transition")
      expect.unreachable();
  });

  // Why: archived is final: a retry, a resume or a second archive is refused and changes nothing, so a terminal
  // transition never fires twice.
  it("an archived project accepts no event", () => {
    const archived: ProjectState = { tag: "archived", projectId: P };
    const events: readonly ProjectEvent[] = [
      { type: "provision_retried" },
      { type: "owner_resume" },
      { type: "owner_suspend" },
      { type: "all_scopes_self_checked" },
      archive(),
    ];
    for (const event of events) {
      expect(refusal(projectTransition, archived, event)).toStrictEqual({
        rejected: "invalid_transition",
        state: archived,
        event,
      });
    }
  });
});
