import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import { keepShipRecord, recordAdmission, submitIntake } from "@acharapakha/factory-platform-db";
import { clean, openProject, untrusted } from "@acharapakha/factory-platform-db/live-run";
import { observeTrackerUpdate, type TrackerObservation, trackerUpdates } from "../src/api/index.ts";

const read: TrackerObservation = {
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
};

async function setup(t: TestContext) {
  const { context, projectId, openAsClient, asOwner } = await openProject(t);
  const client = await openAsClient();
  const start = (commandId: string) =>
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
        ticket: {
          identifier: "issue",
          tracker: { teamId: "team", stateId: "todo" },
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
  return { context, projectId, start, admit, projectItem, next, asOwner };
}

test("an end overtakes an unsent start, and a new try supersedes the old end", async (t) => {
  const { context, start, admit, projectItem, next } = await setup(t);
  await start("first");
  assert.deepEqual(await trackerUpdates(context), []);
  await admit("first");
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

test("missing and ambiguous mappings require a correction, which a read can confirm", async (t) => {
  const { context, admit, next } = await setup(t);
  await admit("first");
  for (const states of [read.states.slice(0, 2), read.states.concat(read.states)]) {
    assert.equal(await observeTrackerUpdate(context, await next(), { ...read, states }), undefined);
    assert.equal((await next()).reason, "state_mapping");
  }
  assert.equal(await observeTrackerUpdate(context, await next(), read), undefined);
  await observeTrackerUpdate(context, await next(), { ...read, stateId: "working" });
  assert.deepEqual(await trackerUpdates(context), []);
});

test("a team without permission requires manual correction", async (t) => {
  const { context, admit, next } = await setup(t);
  await admit("first");
  assert.equal(await observeTrackerUpdate(context, await next(), { ...read, authorized: false }), undefined);
  assert.equal((await next()).reason, "not_authorized");
});

test("a human edit blocks a pending change even on an authorized team", async (t) => {
  const { context, admit, next } = await setup(t);
  await admit("first");
  assert.equal(await observeTrackerUpdate(context, await next(), { ...read, stateId: "done" }), undefined);
  assert.equal((await next()).reason, "state_conflict");
});

test("a changed mapping cannot confirm a write to a different state", async (t) => {
  const { context, admit, next } = await setup(t);
  await admit("first");
  await observeTrackerUpdate(context, await next(), read);
  const states = read.states.map((s) => (s.id === "working" ? { ...s, id: "replacement" } : s));
  await observeTrackerUpdate(context, await next(), { ...read, states, stateId: "replacement" });
  assert.equal((await next()).reason, "state_mapping");
});

test("only acceptance for the last traversal wins over cancellation", async (t) => {
  const { context, projectId, admit, projectItem, next, asOwner } = await setup(t);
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
  await asOwner("update public.items_projection set status='cancelled' where project_id=$1 and item_id='item-1'", [
    projectId,
  ]);
  const update = await next();
  assert.equal(update.desired, "completed");
  assert.deepEqual(await observeTrackerUpdate(context, update, read), { issueId: "issue", stateId: "done" });
});
