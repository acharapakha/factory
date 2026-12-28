import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import {
  advanceTrackerUpdate,
  keepShipRecord,
  readTrackerVersion,
  reconcileTrackerUpdates,
  recordAdmission,
  submitIntake,
} from "@acharapakha/factory-platform-db";
import { clean, openProject, untrusted } from "@acharapakha/factory-platform-db/live-run";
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

async function setup(t: TestContext) {
  const { context, projectId, openAsClient, asOwner } = await openProject(t);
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
      (n) => ({ ok: true, value: { itemId: `item-${n}` } }),
      (recoveryRef) => ({ code: "invalid_request", recovery: { variant: "ref", recoveryRef } }),
    );
  const admit = async (command: string) => {
    const { resultingRef } = await start(command);
    assert.ok(resultingRef);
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
    assert.equal(updates.length, 1);
    const [update] = updates;
    assert.ok(update);
    return update;
  };
  const owner = async (reason: string, desired = "started") => {
    assert.deepEqual(await trackerUpdates(context), []);
    assert.deepEqual(
      await asOwner(
        "select desired,state,reason from public.tracker_updates where project_id=$1 and state <> 'superseded'",
        [projectId],
      ),
      [{ desired, state: "needs_owner", reason }],
    );
  };
  return { context, projectId, start, admit, projectItem, next, asOwner, owner };
}

test("an end overtakes an unsent start, and a new try supersedes the old end", async (t) => {
  const { context, projectId, start, admit, projectItem, next, asOwner } = await setup(t);
  await start("first");
  assert.deepEqual(await trackerUpdates(context), []);
  await admit("first");
  assert.deepEqual(await trackerUpdates(context, (source) => source.teamId === "other"), []);
  assert.deepEqual(await asOwner("select item_id from public.tracker_updates where project_id=$1", [projectId]), []);
  const pending = await next();
  assert.equal(pending.desired, "started");
  await projectItem();
  assert.equal(await observeTrackerUpdate(context, pending, read), undefined);
  const failed = await next();
  assert.equal(failed.desired, "unstarted");
  assert.equal(failed.expectedStateId, "todo");
  await admit("again");
  assert.equal(await observeTrackerUpdate(context, failed, read), undefined);
  assert.equal((await next()).itemId, "item-2");
});

test("a superseded update starts fresh from the latest confirmed state", async (t) => {
  const { context, admit, next, projectItem } = await setup(t);
  await admit("first");
  const end = () => "unstarted" as const;
  const [pending] = await reconcileTrackerUpdates(context, end);
  assert.ok(pending);
  await advanceTrackerUpdate(context, pending, end, () => ({ state: "sending", targetStateId: "old-todo" }));
  await observeTrackerUpdate(context, await next(), read);
  await observeTrackerUpdate(context, await next(), { ...read, stateId: "working" });
  await projectItem();
  const renewed = await next();
  assert.deepEqual(renewed, { ...pending, expectedStateId: "working" });
  assert.deepEqual(await next(), renewed);
});

test("the first scan after a restart skips an older try that ended offline", async (t) => {
  const { admit, projectItem, next } = await setup(t);
  await admit("first");
  await projectItem();
  await admit("retry");
  assert.equal((await next()).itemId, "item-2");
});

test("one claim survives a lost reply and keeps a later try out until read-back", async (t) => {
  const { context, start, admit, projectItem, next } = await setup(t);
  await admit("first");
  const pending = await next();
  const claim = () => observeTrackerUpdate(context, pending, read);
  assert.deepEqual((await Promise.all([claim(), claim()])).filter(Boolean), [{ issueId: "issue", stateId: "working" }]);
  await projectItem("cancelled");
  const sent = await next();
  assert.equal(sent.state, "sending");
  await observeTrackerUpdate(context, sent, null);
  const verifying = await next();
  assert.equal(verifying.state, "verifying");
  assert.deepEqual((await start("early")).decline?.recovery, {
    variant: "ref",
    recoveryRef: "tracker_write_unsettled",
  });
  assert.equal(await claim(), undefined);
  await observeTrackerUpdate(context, verifying, { ...read, stateId: "working" });
  const cancelled = await next();
  assert.equal(cancelled.expectedStateId, "working");
  assert.equal(cancelled.desired, "unstarted");
  assert.equal((await start("retry")).disposition, "applied");
});

for (const states of [read.states.slice(0, 2), read.states.concat(read.states)]) {
  test(`a mapping with ${states.length} states waits for a new desired status`, async (t) => {
    const { context, admit, next, owner, projectItem } = await setup(t);
    await admit("first");
    const pending = await next();
    const [a, b] = await Promise.all([1, 2].map(() => observeTrackerUpdate(context, pending, { ...read, states })));
    assert.deepEqual([a, b].filter(Boolean), [{ desired: "started", reason: "state_mapping" }]);
    await owner("state_mapping");
    await observeTrackerUpdate(context, pending, { ...read, stateId: "working" });
    await owner("state_mapping");
    await projectItem();
    assert.equal((await next()).desired, "unstarted");
  });
}

for (const status of ["failed", "stopping"]) {
  for (const phase of ["pending", "sending", "verifying"]) {
    test(`an explicit miss settles a ${phase} update while the item becomes ${status}`, async (t) => {
      const { context, admit, next, projectItem, owner } = await setup(t);
      await admit("first");
      if (phase !== "pending") await observeTrackerUpdate(context, await next(), read);
      if (phase === "verifying") await observeTrackerUpdate(context, await next(), null);
      const seen = await next();
      await projectItem(status);
      const desired = status === "failed" ? "unstarted" : "started";
      const miss = phase === "sending" ? "team_not_found" : "not_found";
      const reason = miss === "not_found" ? "issue_changed" : miss;
      assert.deepEqual(await observeTrackerUpdate(context, seen, miss), { desired, reason });
      assert.equal(await observeTrackerUpdate(context, seen, miss), undefined);
      await owner(reason, desired);
    });
  }
}

test("a late miss settles a replacement pending update but cannot clear a later claim", async (t) => {
  const { context, admit, next, projectItem, owner } = await setup(t);
  await admit("first");
  const pending = await next();
  await observeTrackerUpdate(context, pending, read);
  assert.equal(await observeTrackerUpdate(context, pending, "not_found"), undefined);
  const sent = await next();
  assert.equal(sent.state, "sending");
  await projectItem();
  await observeTrackerUpdate(context, sent, read);
  assert.equal((await next()).desired, "unstarted");
  await observeTrackerUpdate(context, pending, "not_found");
  await owner("issue_changed", "unstarted");
});

test("switching off drops an unclaimed update through restart, but the next status can go out", async (t) => {
  const { context, projectId, admit, next, projectItem, asOwner } = await setup(t);
  await admit("first");
  const waiting = await next();
  assert.deepEqual(await settleDisabledUpdates(context, () => false), []);
  assert.equal(await observeTrackerUpdate(context, waiting, read), undefined);
  assert.deepEqual(await trackerUpdates(context), []);
  assert.deepEqual(
    await asOwner("select state,claims,target_state_id,reason from public.tracker_updates where project_id=$1", [
      projectId,
    ]),
    [{ state: "superseded", claims: 0, target_state_id: null, reason: "status_updates_off" }],
  );
  await projectItem();
  const end = await next();
  assert.equal(end.desired, "unstarted");
  await observeTrackerUpdate(context, end, read);
  assert.equal(await readTrackerVersion(context), 1);
});

for (const state of ["sending", "verifying", "pending"]) {
  test(`two deliverers switch off a claimed ${state} update once`, async (t) => {
    const { context, admit, next, projectItem, owner, asOwner, projectId } = await setup(t);
    await admit("first");
    await observeTrackerUpdate(context, await next(), read);
    const sent = await next();
    if (state === "verifying") await observeTrackerUpdate(context, sent, null);
    if (state === "pending") {
      await projectItem("stopping");
      await observeTrackerUpdate(context, sent, read);
    }
    assert.deepEqual(
      await asOwner("select state,claims from public.tracker_updates where project_id=$1", [projectId]),
      [{ state, claims: 1 }],
    );
    const off = () => settleDisabledUpdates(context, () => false);
    assert.deepEqual((await Promise.all([off(), off()])).flat(), [
      { itemId: sent.itemId, desired: "started", reason: "status_updates_off" },
    ]);
    await owner("status_updates_off");
    if (state === "sending") {
      assert.equal(await observeTrackerUpdate(context, sent, { ...read, stateId: "working" }), undefined);
      await owner("status_updates_off_target_seen");
      assert.equal(await readTrackerVersion(context), 0);
    }
  });
}

test("a late miss after switch-off stays with its claim when the next status is already queued", async (t) => {
  const { context, admit, next, projectItem, asOwner, projectId } = await setup(t);
  await admit("first");
  await observeTrackerUpdate(context, await next(), read);
  const sent = await next();
  await settleDisabledUpdates(context, () => false);
  await projectItem();
  const end = await next();
  assert.equal(await observeTrackerUpdate(context, sent, "not_found"), undefined);
  assert.deepEqual(await next(), end);
  assert.deepEqual(
    await asOwner("select reason from public.tracker_updates where project_id=$1 and desired='started'", [projectId]),
    [{ reason: "status_updates_off_issue_changed" }],
  );
});

test("switching off leaves another team, confirmed updates and earlier owner decisions untouched", async (t) => {
  const { context, projectId, admit, next, projectItem, asOwner } = await setup(t);
  await admit("first");
  const rows = () =>
    asOwner("select xmin::text,desired,state from public.tracker_updates where project_id=$1 order by desired", [
      projectId,
    ]);
  const pending = await next();
  const before = await rows();
  await settleDisabledUpdates(context, (source) => source.teamId === read.teamId);
  assert.deepEqual(await rows(), before);
  await observeTrackerUpdate(context, pending, { ...read, stateId: "working" });
  await projectItem();
  await observeTrackerUpdate(context, await next(), "not_found");
  const settled = await rows();
  assert.equal(settled.length, 2);
  assert.deepEqual(await settleDisabledUpdates(context, () => false), []);
  assert.deepEqual(await rows(), settled);
});

test("a team without permission requires manual correction", async (t) => {
  const { context, admit, next, owner } = await setup(t);
  await admit("first");
  await observeTrackerUpdate(context, await next(), { ...read, authorized: false });
  await owner("not_authorized");
});

test("a human edit blocks a pending change even on an authorized team", async (t) => {
  const { context, admit, next, owner } = await setup(t);
  await admit("first");
  await observeTrackerUpdate(context, await next(), { ...read, stateId: "done" });
  await owner("state_conflict");
});

test("a changed mapping cannot confirm a write to a different state", async (t) => {
  const { context, admit, next, owner } = await setup(t);
  await admit("first");
  await observeTrackerUpdate(context, await next(), read);
  const states = read.states.map((s) => (s.id === "working" ? { ...s, id: "replacement" } : s));
  await observeTrackerUpdate(context, await next(), { ...read, states, stateId: "replacement" });
  await owner("state_mapping");
});

async function mergedItem(t: TestContext) {
  const setupResult = await setup(t);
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
  assert.equal((await next()).desired, "started");
  await accept("last");
  assert.equal((await next()).desired, "started");
  await asOwner(
    `update public.items_projection set route=route || '[{"stageId":"later","traversalId":"after"}]'::jsonb
    where project_id=$1`,
    [projectId],
  );
  assert.equal((await next()).desired, "started");

  return setupResult;
}

test("a merged ticket stays In Progress through later stages until delivery", async (t) => {
  const { context, projectId, next, asOwner } = await mergedItem(t);
  await observeTrackerUpdate(context, await next(), { ...read, stateId: "working" });
  assert.deepEqual(await trackerUpdates(context), []);
  await asOwner("update public.items_projection set status='delivered' where project_id=$1", [projectId]);
  const update = await next();
  assert.equal(update.desired, "completed");
  assert.deepEqual(await observeTrackerUpdate(context, update, { ...read, stateId: "working" }), {
    issueId: "issue",
    stateId: "done",
  });
  await observeTrackerUpdate(context, await next(), { ...read, stateId: "done" });
  assert.deepEqual(await trackerUpdates(context), []);
});

for (const status of ["cancelled", "failed"]) {
  test(`a merged item ending as ${status} leaves the tracker alone`, async (t) => {
    const { context, projectId, next, asOwner } = await mergedItem(t);
    const start = await next();
    if (status === "cancelled") {
      await asOwner("update public.items_projection set status='stopping' where project_id=$1", [projectId]);
      assert.deepEqual(await trackerUpdates(context), []);
    }
    await asOwner("update public.items_projection set status=$2 where project_id=$1", [projectId, status]);
    assert.equal(await observeTrackerUpdate(context, start, read), undefined);
    assert.deepEqual(await trackerUpdates(context), []);
  });
}

test("a completion confirmed before verification was introduced stays confirmed", async (t) => {
  const { context } = await mergedItem(t);
  const old = () => "completed" as const;
  const [update] = await reconcileTrackerUpdates(context, old);
  assert.ok(update);
  await advanceTrackerUpdate(context, update, old, () => ({ state: "confirmed", targetStateId: "done" }));
  assert.deepEqual(await trackerUpdates(context), []);
});

for (const state of ["sending", "verifying"]) {
  test(`an issue moved to another team needs its owner while ${state}`, async (t) => {
    const { context, admit, next, owner } = await setup(t);
    await admit("first");
    await observeTrackerUpdate(context, await next(), read);
    if (state === "verifying") await observeTrackerUpdate(context, await next(), null);
    await observeTrackerUpdate(context, await next(), { ...read, teamId: "other" });
    await owner("issue_changed");
  });
}

for (const outcome of ["dismissed", "undelivered"]) {
  test(`an earlier end resumes after a retry is ${outcome}`, async (t) => {
    const { context, admit, next, start, projectItem, asOwner } = await setup(t);
    await admit("first");
    await observeTrackerUpdate(context, await next(), { ...read, stateId: "working" });
    await projectItem();
    const end = await next();
    const retry = (await start("retry", "working")).resultingRef;
    assert.ok(retry);
    assert.deepEqual(await trackerUpdates(context), []);
    if (outcome === "dismissed") {
      await recordAdmission(context, retry.provenanceRef, { variant: "dismissed", reason: "source_update_failed" });
    } else {
      await asOwner("update public.outbox set state=3,attempt_count=1 where dedupe_key=$1", [retry.provenanceRef]);
    }
    assert.deepEqual(await next(), end);
    assert.deepEqual(await observeTrackerUpdate(context, end, { ...read, stateId: "working" }), {
      issueId: "issue",
      stateId: "todo",
    });
    assert.deepEqual((await start("too-early")).decline?.recovery, {
      variant: "ref",
      recoveryRef: "tracker_write_unsettled",
    });
    await observeTrackerUpdate(context, await next(), read);
    assert.deepEqual(await trackerUpdates(context), []);
  });
}

test("fresh reads permit three sends in all before leaving the update to the owner", async (t) => {
  const { context, admit, next, owner } = await setup(t);
  await admit("first");
  const send = { issueId: "issue", stateId: "working" };
  assert.deepEqual(await observeTrackerUpdate(context, await next(), read), send);
  await observeTrackerUpdate(context, await next(), null);
  assert.deepEqual(await observeTrackerUpdate(context, await next(), read), send);
  const sending = await next();
  const retry = () => observeTrackerUpdate(context, sending, read);
  assert.deepEqual((await Promise.all([retry(), retry()])).filter(Boolean), [send]);
  await observeTrackerUpdate(context, await next(), read);
  await owner("write_not_applied");
});

test("a start read before the previous end was confirmed must read the ticket again", async (t) => {
  const { context, admit, next, projectItem, start } = await setup(t);
  await admit("first");
  await observeTrackerUpdate(context, await next(), { ...read, stateId: "working" });
  await projectItem();
  const end = await next();
  const version = await readTrackerVersion(context);
  await observeTrackerUpdate(context, end, { ...read, stateId: "working" });
  await observeTrackerUpdate(context, await next(), read);
  assert.deepEqual((await start("stale", "working", version)).decline?.recovery, {
    variant: "ref",
    recoveryRef: "ticket_changed",
  });
  // A fresh read may also see a human move the ticket back.
  assert.equal((await start("fresh", "working")).disposition, "applied");
});

test("a cancelled item waits for merge compensation", async (t) => {
  const { context, admit, projectItem, projectId, next, asOwner } = await setup(t);
  await admit("first");
  await projectItem("cancelled");
  await asOwner(
    `insert into public.operations values
    ($1,'merge','merge','digest','{"scope":{"itemId":"item-1"},"steps":[{"actionContract":"merge"}]}',
    'compensating','binding','{}')`,
    [projectId],
  );
  assert.deepEqual(await trackerUpdates(context), []);
  assert.deepEqual(await trackerUpdates(context), []);
  await asOwner("update public.operations set state='compensated' where project_id=$1", [projectId]);
  assert.equal((await next()).desired, "unstarted");
});

test("stopping withdraws an unsent start", async (t) => {
  const { context, admit, projectItem, next } = await setup(t);
  await admit("first");
  const pending = await next();
  await projectItem("stopping");
  assert.equal(await observeTrackerUpdate(context, pending, read), undefined);
  assert.deepEqual(await trackerUpdates(context), []);
});

test("stopping reads back a claimed start without retrying it", async (t) => {
  const { context, admit, projectItem, next } = await setup(t);
  await admit("first");
  await observeTrackerUpdate(context, await next(), read);
  await projectItem("stopping");
  const checking = await next();
  assert.ok(checking.verifyOnly);
  const { states: _states, ...ticket } = read;
  assert.equal(await observeTrackerUpdate(context, checking, ticket), undefined);
  assert.deepEqual(await trackerUpdates(context), []);
});

test("a confirmed return to To Do leaves subsequent scans", async (t) => {
  const { context, admit, projectItem, next } = await setup(t);
  await admit("first");
  await projectItem();
  await observeTrackerUpdate(context, await next(), read);
  for (let poll = 0; poll < 2; poll++)
    await reconcileTrackerUpdates(context, () => assert.fail("reconsidered a settled end"));
});
