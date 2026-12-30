import { afterEach, describe, expect, it } from "bun:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  advanceTrackerUpdate,
  keepShipRecord,
  readTrackerVersion,
  reconcileTrackerUpdates,
  recordAdmission,
  submitIntake,
} from "@acharapakha/factory-platform-db";
import { clean, closeLiveProjects, openProject, untrusted } from "@acharapakha/factory-platform-db/live-run";
import {
  observeTrackerUpdate,
  settleDisabledUpdates,
  type TrackerObservation,
  trackerUpdates,
} from "../src/api/index.ts";

const read = {
  connectorInstanceId: "tracker",
  issueId: "issue",
  teamId: "team",
  authorized: true,
  stateId: "todo",
  states: [
    { teamId: "team", id: "todo", name: "To Do", category: "unstarted" },
    { teamId: "team", id: "working", name: "In Progress", category: "started" },
    { teamId: "team", id: "done", name: "Done", category: "completed" },
  ],
} satisfies TrackerObservation;

async function setup(stagePlans?: Record<string, { gates: string[] }>) {
  const { context, projectId, openAsClient, asOwner } = await openProject();
  const client = await openAsClient();
  const start = async (commandId: string, stateId = "todo", trackerVersion?: number) =>
    submitIntake(
      client,
      {
        commandId,
        operationName: "SubmitIntake",
        target: "issue",
        preconditions: {},
        payload: { ticketRef: "issue" },
        originalSchemaId: "urn:factory:intake:SubmitIntake:1",
        causation: { variant: "root", correlationId: commandId },
        servingBuild: "test",
      },
      {
        connectorInstanceId: "tracker",
        sourceObjectId: "issue",
        workType: "change",
        trackerVersion: trackerVersion ?? (await readTrackerVersion(context)),
        ticket: {
          identifier: "issue",
          tracker: { teamId: "team", stateId },
          objective: { text: "Text", labels: untrusted("issue") },
        },
      },
      (n) => ({ ok: true, value: { itemId: `item-${n}`, ...(stagePlans && { stagePlans }) } }),
      (recoveryRef) => ({ code: "invalid_request", recovery: { variant: "ref", recoveryRef } }),
    );
  const admit = async (command: string) => {
    const { resultingRef } = await start(command);
    if (!resultingRef) expect.unreachable();
    await recordAdmission(context, resultingRef.provenanceRef, {
      variant: "admitted",
      repository: "repo",
      baseRevision: "base",
    });
  };
  const projectItem = (status = "failed") =>
    asOwner(
      `insert into public.items_projection values
       ($1,'item-1','change',$2,0,'{"variant":"stable"}',null,'[{"stageId":"ship","traversalId":"last"}]',4,'end')`,
      [projectId, status],
    );
  const next = async () => {
    const updates = await trackerUpdates(context);
    if (updates.length !== 1) expect.unreachable();
    const [update] = updates;
    if (!update) expect.unreachable();
    return update;
  };
  const owner = async (reason: string, desired = "started") => {
    expect(await trackerUpdates(context)).toStrictEqual([]);
    expect(
      await asOwner(
        "select desired,state,reason from public.tracker_updates where project_id=$1 and state <> 'superseded'",
        [projectId],
      ),
    ).toStrictEqual([{ desired, state: "needs_owner", reason }]);
  };
  return { context, projectId, start, admit, projectItem, next, asOwner, owner };
}

async function mergedItem() {
  const setupResult = await setup();
  const { context, projectId, admit, projectItem, next, asOwner } = setupResult;
  await admit("first");
  const accept = async (traversalId: string) => {
    const target = { system: "host", object: "main", revision: traversalId };
    const revisionDigest = digest(target);
    const approvalId = `approval-${traversalId}`;
    const assessment = {
      assessmentId: traversalId,
      approvalId,
      scope: { projectId, itemId: "item-1", traversalId },
      gateKind: "ship",
      operationKey: "merge",
      inputDigest: revisionDigest,
      questions: [],
      findings: [],
      ci: "green",
      verdict: "owner_required",
      labels: clean,
    };
    await keepShipRecord(context, "assessment", traversalId, async () => ({
      subjectId: approvalId,
      body: { assessment },
    }));
    await keepShipRecord(context, "accepted", revisionDigest, async () => ({
      subjectId: traversalId,
      body: {
        revisionRef: traversalId,
        revisionDigest,
        target,
        integrityDecisionRef: approvalId,
        policyRevision: "policy",
        approver: { kind: "human", instanceId: "instance", actorId: "owner" },
        evidenceRefs: [traversalId],
        changeSetLabels: clean,
        snapshotLabels: clean,
        parents: [],
      },
    }));
  };
  await accept("old");
  await projectItem("running");
  if ((await next()).desired !== "started") expect.unreachable();
  await accept("last");
  if ((await next()).desired !== "started") expect.unreachable();
  await asOwner(
    `update public.items_projection set route=route || '[{"stageId":"later","traversalId":"after"}]'::jsonb
    where project_id=$1`,
    [projectId],
  );
  if ((await next()).desired !== "started") expect.unreachable();

  return setupResult;
}

describe("status", () => {
  afterEach(closeLiveProjects);

  it("an end overtakes an unsent start, and a new try supersedes the old end", async () => {
    const { context, projectId, start, admit, projectItem, next, asOwner } = await setup();
    await start("first");
    expect(await trackerUpdates(context)).toStrictEqual([]);
    await admit("first");
    expect(await trackerUpdates(context, (source) => source.teamId === "other")).toStrictEqual([]);
    expect(await asOwner("select item_id from public.tracker_updates where project_id=$1", [projectId])).toStrictEqual(
      [],
    );
    const pending = await next();
    if (pending.desired !== "started") expect.unreachable();
    await projectItem();
    expect(await observeTrackerUpdate(context, pending, read)).toBe(undefined);
    const failed = await next();
    if (failed.desired !== "unstarted") expect.unreachable();
    if (failed.expectedStateId !== "todo") expect.unreachable();
    await admit("again");
    expect(await observeTrackerUpdate(context, failed, read)).toBe(undefined);
    if ((await next()).itemId !== "item-2") expect.unreachable();
  });

  it("a superseded update starts fresh from the latest confirmed state", async () => {
    const { context, admit, next, projectItem } = await setup();
    await admit("first");
    const end = () => "unstarted" as const;
    const [pending] = await reconcileTrackerUpdates(context, end);
    if (!pending) expect.unreachable();
    await advanceTrackerUpdate(context, pending, end, () => ({ state: "sending", targetStateId: "old-todo" }));
    await observeTrackerUpdate(context, await next(), read);
    await observeTrackerUpdate(context, await next(), { ...read, stateId: "working" });
    await projectItem();
    const renewed = await next();
    expect(renewed).toStrictEqual({ ...pending, expectedStateId: "working" });
    expect(await next()).toStrictEqual(renewed);
  });

  it("the first scan after a restart skips an older try that ended offline", async () => {
    const { admit, projectItem, next } = await setup();
    await admit("first");
    await projectItem();
    await admit("retry");
    if ((await next()).itemId !== "item-2") expect.unreachable();
  });

  it("one claim survives a lost reply and keeps a later try out until read-back", async () => {
    const { context, start, admit, projectItem, next } = await setup();
    await admit("first");
    const pending = await next();
    const claim = () => observeTrackerUpdate(context, pending, read);
    expect((await Promise.all([claim(), claim()])).filter(Boolean)).toStrictEqual([
      { issueId: "issue", stateId: "working" },
    ]);
    await projectItem("cancelled");
    const sent = await next();
    if (sent.state !== "sending") expect.unreachable();
    await observeTrackerUpdate(context, sent, null);
    const verifying = await next();
    if (verifying.state !== "verifying") expect.unreachable();
    expect((await start("early")).decline?.recovery).toStrictEqual({
      variant: "ref",
      recoveryRef: "tracker_write_unsettled",
    });
    expect(await claim()).toBe(undefined);
    await observeTrackerUpdate(context, verifying, { ...read, stateId: "working" });
    const cancelled = await next();
    if (cancelled.expectedStateId !== "working") expect.unreachable();
    if (cancelled.desired !== "unstarted") expect.unreachable();
    if ((await start("retry")).disposition !== "applied") expect.unreachable();
  });

  for (const states of [
    [
      ...read.states.filter((state) => state.category !== "started"),
      { teamId: "team", id: "doing", name: "Doing", category: "started" as const },
      { teamId: "team", id: "building", name: "Building", category: "started" as const },
    ],
    read.states.concat(read.states),
  ]) {
    // Why: an ambiguous wanted kind needs the owner until a new desired status replaces it.
    it(`a mapping with ${states.length} states waits for a new desired status`, async () => {
      const { context, admit, next, owner, projectItem } = await setup();
      await admit("first");
      const pending = await next();
      const [a, b] = await Promise.all([1, 2].map(() => observeTrackerUpdate(context, pending, { ...read, states })));
      expect([a, b].filter(Boolean)).toStrictEqual([{ desired: "started", reason: "state_mapping" }]);
      await owner("state_mapping");
      await observeTrackerUpdate(context, pending, { ...read, stateId: "working" });
      await owner("state_mapping");
      await projectItem();
      if ((await next()).desired !== "unstarted") expect.unreachable();
    });
  }

  for (const status of ["failed", "stopping"]) {
    for (const phase of ["pending", "sending", "verifying"]) {
      it(`an explicit miss settles a ${phase} update while the item becomes ${status}`, async () => {
        const { context, admit, next, projectItem, owner } = await setup();
        await admit("first");
        if (phase !== "pending") await observeTrackerUpdate(context, await next(), read);
        if (phase === "verifying") await observeTrackerUpdate(context, await next(), null);
        const seen = await next();
        await projectItem(status);
        const desired = status === "failed" ? "unstarted" : "started";
        const miss = phase === "sending" ? "team_not_found" : "not_found";
        const reason = miss === "not_found" ? "issue_changed" : miss;
        expect(await observeTrackerUpdate(context, seen, miss)).toStrictEqual({ desired, reason });
        expect(await observeTrackerUpdate(context, seen, miss)).toBe(undefined);
        await owner(reason, desired);
      });
    }
  }

  it("a late miss settles a replacement pending update but cannot clear a later claim", async () => {
    const { context, admit, next, projectItem, owner } = await setup();
    await admit("first");
    const pending = await next();
    await observeTrackerUpdate(context, pending, read);
    expect(await observeTrackerUpdate(context, pending, "not_found")).toBe(undefined);
    const sent = await next();
    if (sent.state !== "sending") expect.unreachable();
    await projectItem();
    await observeTrackerUpdate(context, sent, read);
    if ((await next()).desired !== "unstarted") expect.unreachable();
    await observeTrackerUpdate(context, pending, "not_found");
    await owner("issue_changed", "unstarted");
  });

  it("switching off drops an unclaimed update through restart, but the next status can go out", async () => {
    const { context, projectId, admit, next, projectItem, asOwner } = await setup();
    await admit("first");
    const waiting = await next();
    expect(await settleDisabledUpdates(context, () => false)).toStrictEqual([]);
    expect(await observeTrackerUpdate(context, waiting, read)).toBe(undefined);
    expect(await trackerUpdates(context)).toStrictEqual([]);
    expect(
      await asOwner("select state,claims,target_state_id,reason from public.tracker_updates where project_id=$1", [
        projectId,
      ]),
    ).toStrictEqual([{ state: "superseded", claims: 0, target_state_id: null, reason: "status_updates_off" }]);
    await projectItem();
    const end = await next();
    if (end.desired !== "unstarted") expect.unreachable();
    await observeTrackerUpdate(context, end, read);
    expect(await readTrackerVersion(context)).toBe(1);
  });

  for (const state of ["sending", "verifying", "pending"]) {
    it(`two deliverers switch off a claimed ${state} update once`, async () => {
      const { context, admit, next, projectItem, owner, asOwner, projectId } = await setup();
      await admit("first");
      await observeTrackerUpdate(context, await next(), read);
      const sent = await next();
      if (state === "verifying") await observeTrackerUpdate(context, sent, null);
      if (state === "pending") {
        await projectItem("stopping");
        await observeTrackerUpdate(context, sent, read);
      }
      expect(
        await asOwner("select state,claims from public.tracker_updates where project_id=$1", [projectId]),
      ).toStrictEqual([{ state, claims: 1 }]);
      const off = () => settleDisabledUpdates(context, () => false);
      expect((await Promise.all([off(), off()])).flat()).toStrictEqual([
        { itemId: sent.itemId, desired: "started", reason: "status_updates_off" },
      ]);
      await owner("status_updates_off");
      if (state === "sending") {
        expect(await observeTrackerUpdate(context, sent, { ...read, stateId: "working" })).toBe(undefined);
        await owner("status_updates_off_target_seen");
        expect(await readTrackerVersion(context)).toBe(0);
      }
    });
  }

  it("a late miss after switch-off stays with its claim when the next status is already queued", async () => {
    const { context, admit, next, projectItem, asOwner, projectId } = await setup();
    await admit("first");
    await observeTrackerUpdate(context, await next(), read);
    const sent = await next();
    await settleDisabledUpdates(context, () => false);
    await projectItem();
    const end = await next();
    expect(await observeTrackerUpdate(context, sent, "not_found")).toBe(undefined);
    expect(await next()).toStrictEqual(end);
    expect(
      await asOwner("select reason from public.tracker_updates where project_id=$1 and desired='started'", [projectId]),
    ).toStrictEqual([{ reason: "status_updates_off_issue_changed" }]);
  });

  it("switching off leaves another team, confirmed updates and earlier owner decisions untouched", async () => {
    const { context, projectId, admit, next, projectItem, asOwner } = await setup();
    await admit("first");
    const rows = () =>
      asOwner("select xmin::text,desired,state from public.tracker_updates where project_id=$1 order by desired", [
        projectId,
      ]);
    const pending = await next();
    const before = await rows();
    await settleDisabledUpdates(context, (source) => source.teamId === read.teamId);
    expect(await rows()).toStrictEqual(before);
    await observeTrackerUpdate(context, pending, { ...read, stateId: "working" });
    await projectItem();
    await observeTrackerUpdate(context, await next(), "not_found");
    const settled = await rows();
    if (settled.length !== 2) expect.unreachable();
    expect(await settleDisabledUpdates(context, () => false)).toStrictEqual([]);
    expect(await rows()).toStrictEqual(settled);
  });

  it("a team without permission requires manual correction", async () => {
    const { context, admit, next, owner } = await setup();
    await admit("first");
    await observeTrackerUpdate(context, await next(), { ...read, authorized: false });
    await owner("not_authorized");
  });

  it("a human edit blocks a pending change even on an authorized team", async () => {
    const { context, admit, next, owner } = await setup();
    await admit("first");
    await observeTrackerUpdate(context, await next(), { ...read, stateId: "done" });
    await owner("state_conflict");
  });

  it("a changed mapping cannot confirm a write to a different state", async () => {
    const { context, admit, next, owner } = await setup();
    await admit("first");
    await observeTrackerUpdate(context, await next(), read);
    const states = read.states.map((s) => (s.id === "working" ? { ...s, id: "replacement" } : s));
    await observeTrackerUpdate(context, await next(), { ...read, states, stateId: "replacement" });
    await owner("state_mapping");
  });

  // Why: resting a skipped start must leave the admission state available for the Done claim.
  it("a skipped start rests until Done is claimed from the admission state", async () => {
    const { context, projectId, next, asOwner, owner } = await mergedItem();
    const states = read.states.filter((state) => state.category !== "started");
    const observation = { ...read, states };
    expect(await observeTrackerUpdate(context, await next(), observation)).toStrictEqual({
      desired: "started",
      reason: "no_such_state",
    });
    await owner("no_such_state");
    expect(await trackerUpdates(context)).toStrictEqual([]);
    await asOwner("update public.items_projection set status='delivered' where project_id=$1", [projectId]);
    const done = await next();
    expect(done).toMatchObject({ desired: "completed", expectedStateId: "todo" });
    expect(await observeTrackerUpdate(context, done, observation)).toStrictEqual({
      issueId: "issue",
      stateId: "done",
    });
  });

  it("a merged ticket stays In Progress through later stages until delivery", async () => {
    const { context, projectId, next, asOwner } = await mergedItem();
    await observeTrackerUpdate(context, await next(), { ...read, stateId: "working" });
    expect(await trackerUpdates(context)).toStrictEqual([]);
    await asOwner("update public.items_projection set status='delivered' where project_id=$1", [projectId]);
    const update = await next();
    if (update.desired !== "completed") expect.unreachable();
    expect(await observeTrackerUpdate(context, update, { ...read, stateId: "working" })).toStrictEqual({
      issueId: "issue",
      stateId: "done",
    });
    await observeTrackerUpdate(context, await next(), { ...read, stateId: "done" });
    expect(await trackerUpdates(context)).toStrictEqual([]);
  });

  const report = { investigate: { gates: [] }, review: { gates: [] } };

  // Why: a plan or report never has a merge, so its delivery alone has to complete the ticket.
  for (const end of ["delivered", "closed"]) {
    it(`a report that is ${end} completes its ticket, but not before`, async () => {
      const { context, projectId, admit, projectItem, next, asOwner } = await setup(report);
      await admit("first");
      await projectItem("running");
      await observeTrackerUpdate(context, await next(), { ...read, stateId: "working" });
      expect(await trackerUpdates(context)).toStrictEqual([]);
      await asOwner("update public.items_projection set status=$2 where project_id=$1", [projectId, end]);
      const update = await next();
      expect(update).toMatchObject({ desired: "completed", expectedStateId: "working" });
      expect(await observeTrackerUpdate(context, update, { ...read, stateId: "working" })).toStrictEqual({
        issueId: "issue",
        stateId: "done",
      });
      await observeTrackerUpdate(context, await next(), { ...read, stateId: "done" });
      expect(await trackerUpdates(context)).toStrictEqual([]);
    });
  }

  it("a delivered report leaves a ticket that a person moved alone", async () => {
    const { context, admit, projectItem, next } = await setup(report);
    await admit("first");
    await observeTrackerUpdate(context, await next(), { ...read, stateId: "working" });
    await projectItem("delivered");
    expect(await observeTrackerUpdate(context, await next(), read)).toStrictEqual({
      desired: "completed",
      reason: "state_conflict",
    });
    expect(await trackerUpdates(context)).toStrictEqual([]);
  });

  for (const status of ["cancelled", "failed"]) {
    it(`a report that is ${status} is not completed`, async () => {
      const { admit, projectItem, next } = await setup(report);
      await admit("first");
      await projectItem(status);
      expect((await next()).desired).toBe("unstarted");
    });
  }

  // Why: a change without a proved merge must not look done.
  it("a delivered change without an accepted merge is not completed", async () => {
    const { context, admit, projectItem } = await setup({ implement: { gates: [] }, ship: { gates: ["ship_gate"] } });
    await admit("first");
    await projectItem("delivered");
    expect(await trackerUpdates(context)).toStrictEqual([]);
  });

  for (const status of ["cancelled", "failed"]) {
    it(`a merged item ending as ${status} leaves the tracker alone`, async () => {
      const { context, projectId, next, asOwner } = await mergedItem();
      const start = await next();
      if (status === "cancelled") {
        await asOwner("update public.items_projection set status='stopping' where project_id=$1", [projectId]);
        expect(await trackerUpdates(context)).toStrictEqual([]);
      }
      await asOwner("update public.items_projection set status=$2 where project_id=$1", [projectId, status]);
      expect(await observeTrackerUpdate(context, start, read)).toBe(undefined);
      expect(await trackerUpdates(context)).toStrictEqual([]);
    });
  }

  it("a completion confirmed before verification was introduced stays confirmed", async () => {
    const { context } = await mergedItem();
    const old = () => "completed" as const;
    const [update] = await reconcileTrackerUpdates(context, old);
    if (!update) expect.unreachable();
    await advanceTrackerUpdate(context, update, old, () => ({ state: "confirmed", targetStateId: "done" }));
    expect(await trackerUpdates(context)).toStrictEqual([]);
  });

  for (const state of ["sending", "verifying"]) {
    it(`an issue moved to another team needs its owner while ${state}`, async () => {
      const { context, admit, next, owner } = await setup();
      await admit("first");
      await observeTrackerUpdate(context, await next(), read);
      if (state === "verifying") await observeTrackerUpdate(context, await next(), null);
      await observeTrackerUpdate(context, await next(), { ...read, teamId: "other" });
      await owner("issue_changed");
    });
  }

  for (const outcome of ["dismissed", "undelivered"]) {
    it(`an earlier end resumes after a retry is ${outcome}`, async () => {
      const { context, admit, next, start, projectItem, asOwner } = await setup();
      await admit("first");
      await observeTrackerUpdate(context, await next(), { ...read, stateId: "working" });
      await projectItem();
      const end = await next();
      const retry = (await start("retry", "working")).resultingRef;
      if (!retry) expect.unreachable();
      expect(await trackerUpdates(context)).toStrictEqual([]);
      if (outcome === "dismissed") {
        await recordAdmission(context, retry.provenanceRef, { variant: "dismissed", reason: "source_update_failed" });
      } else {
        await asOwner("update public.outbox set state=3,attempt_count=1 where dedupe_key=$1", [retry.provenanceRef]);
      }
      expect(await next()).toStrictEqual(end);
      expect(await observeTrackerUpdate(context, end, { ...read, stateId: "working" })).toStrictEqual({
        issueId: "issue",
        stateId: "todo",
      });
      expect((await start("too-early")).decline?.recovery).toStrictEqual({
        variant: "ref",
        recoveryRef: "tracker_write_unsettled",
      });
      await observeTrackerUpdate(context, await next(), read);
      expect(await trackerUpdates(context)).toStrictEqual([]);
    });
  }

  it("fresh reads permit three sends in all before leaving the update to the owner", async () => {
    const { context, admit, next, owner } = await setup();
    await admit("first");
    const send = { issueId: "issue", stateId: "working" };
    expect(await observeTrackerUpdate(context, await next(), read)).toStrictEqual(send);
    await observeTrackerUpdate(context, await next(), null);
    expect(await observeTrackerUpdate(context, await next(), read)).toStrictEqual(send);
    const sending = await next();
    const retry = () => observeTrackerUpdate(context, sending, read);
    expect((await Promise.all([retry(), retry()])).filter(Boolean)).toStrictEqual([send]);
    await observeTrackerUpdate(context, await next(), read);
    await owner("write_not_applied");
  });

  it("a start read before the previous end was confirmed must read the ticket again", async () => {
    const { context, admit, next, projectItem, start } = await setup();
    await admit("first");
    await observeTrackerUpdate(context, await next(), { ...read, stateId: "working" });
    await projectItem();
    const end = await next();
    const version = await readTrackerVersion(context);
    await observeTrackerUpdate(context, end, { ...read, stateId: "working" });
    await observeTrackerUpdate(context, await next(), read);
    expect((await start("stale", "working", version)).decline?.recovery).toStrictEqual({
      variant: "ref",
      recoveryRef: "ticket_changed",
    });
    // A fresh read may also see a human move the ticket back.
    if ((await start("fresh", "working")).disposition !== "applied") expect.unreachable();
  });

  it("a cancelled item waits for merge compensation", async () => {
    const { context, admit, projectItem, projectId, next, asOwner } = await setup();
    await admit("first");
    await projectItem("cancelled");
    await asOwner(
      `insert into public.operations values
    ($1,'merge','merge','digest','{"scope":{"itemId":"item-1"},"steps":[{"actionContract":"merge"}]}',
    'compensating','binding','{}')`,
      [projectId],
    );
    expect(await trackerUpdates(context)).toStrictEqual([]);
    expect(await trackerUpdates(context)).toStrictEqual([]);
    await asOwner("update public.operations set state='compensated' where project_id=$1", [projectId]);
    if ((await next()).desired !== "unstarted") expect.unreachable();
  });

  it("stopping withdraws an unsent start", async () => {
    const { context, admit, projectItem, next } = await setup();
    await admit("first");
    const pending = await next();
    await projectItem("stopping");
    expect(await observeTrackerUpdate(context, pending, read)).toBe(undefined);
    expect(await trackerUpdates(context)).toStrictEqual([]);
  });

  it("stopping reads back a claimed start without retrying it", async () => {
    const { context, admit, projectItem, next } = await setup();
    await admit("first");
    await observeTrackerUpdate(context, await next(), read);
    await projectItem("stopping");
    const checking = await next();
    if (!checking.verifyOnly) expect.unreachable();
    const { states: _states, ...ticket } = read;
    expect(await observeTrackerUpdate(context, checking, ticket)).toBe(undefined);
    expect(await trackerUpdates(context)).toStrictEqual([]);
  });

  it("a confirmed return to To Do leaves subsequent scans", async () => {
    const { context, admit, projectItem, next } = await setup();
    await admit("first");
    await projectItem();
    await observeTrackerUpdate(context, await next(), read);
    for (let poll = 0; poll < 2; poll++)
      await reconcileTrackerUpdates(context, () => expect.unreachable("reconsidered a settled end"));
  });
});
