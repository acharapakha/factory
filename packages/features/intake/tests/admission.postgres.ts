// The admission of a ticket on PostgreSQL. Run by packages/platform-db/tests/postgres.sh.
import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { readItemIntake, readWork, submitIntake } from "@acharapakha/factory-platform-db";
import { openProject, untrusted } from "@acharapakha/factory-testkit/live-run";
import { type IntakeOptions, intakeActivities } from "../src/activities/index.ts";

const text = "Fix the login page";

async function setup(t: TestContext) {
  const project = await openProject(t);
  const { actor, projectId, context } = project;
  const receipt = await submitIntake(
    await project.openAsClient(),
    {
      commandId: "start",
      operationName: "SubmitIntake",
      target: "EX-1",
      preconditions: {},
      payload: { ticketRef: "EX-1" },
      originalSchemaId: "urn:factory:intake:SubmitIntake:1",
      causation: { variant: "root", correlationId: "start" },
      servingBuild: "test",
    },
    {
      connectorInstanceId: "tracker",
      sourceObjectId: "ticket-1",
      ticket: { identifier: "EX-1", objective: { text, labels: untrusted("ticket-1") } },
      workType: "change",
    },
    () => ({ ok: true, value: { itemId: "item-1" } }),
    () => ({ code: "invalid_request", recovery: { variant: "none" } }),
  );
  const intakeId = receipt.resultingRef?.provenanceRef ?? "";
  const files = new Map<string, Uint8Array>();
  const admission = (change: Partial<IntakeOptions>) => {
    const activities = intakeActivities({
      context,
      producer: actor,
      files: {
        async put(project, bytes) {
          const digest = digestBytes(bytes);
          files.set(digest, bytes);
          return { ok: true, value: { projectId: project, digest, size: bytes.length } };
        },
      },
      updateSource: async () => ({ ok: true, value: { repository: "repo-1", baseRevision: "a".repeat(40) } }),
      ...change,
    });
    return (id = intakeId) => activities["intake.prepareAdmission.v1"]({ projectId, intakeId: id });
  };
  const texts = () =>
    project.asOwner(
      "select n.labels, encode(n.digest,'hex') as digest from public.artifacts a join public.content_nodes n on (n.project_id,n.id)=(a.project_id,a.id) where a.media_kind='ticket_objective' and a.project_id=$1",
      [projectId],
    );
  return { ...project, files, admission, texts };
}

// Why: the first turn is built from the stored ticket, so an admitted item must have it, and its base must be fixed.
test("an admission stores the ticket text and the fetched base once", async (t) => {
  const { context, files, admission, texts } = await setup(t);
  // The text is missing when the store fails, so the item must not be admitted yet.
  await assert.rejects(
    admission({ files: { put: async () => ({ ok: false, error: { kind: "io", message: "full" } }) } })(),
    /file store/,
  );
  assert.equal((await readItemIntake(context, "item-1"))?.record.disposition, "observed");

  assert.deepEqual(await admission({})(), { variant: "admit" });
  // A retry must not move the base: another fetch could name a newer revision.
  const moved = async () => ({ ok: true, value: { repository: "repo-1", baseRevision: "b".repeat(40) } }) as const;
  assert.deepEqual(await admission({ updateSource: moved })(), { variant: "admit" });
  const intake = await readItemIntake(context, "item-1");
  assert.deepEqual([intake?.repository, intake?.baseRevision], ["repo-1", "a".repeat(40)]);
  assert.equal(intake?.record.admittedItemId, "item-1");
  const digest = digestBytes(Buffer.from(text));
  assert.deepEqual(await texts(), [{ labels: untrusted("ticket-1"), digest: digest.slice(7) }]);
  assert.equal(Buffer.from(files.get(digest) ?? []).toString(), text);
});

// Why: a store that can never keep the text would otherwise be asked again without an end, and the project stays taken.
test("a ticket text that can't be stored refuses the start and keeps the reason", async (t) => {
  const { context, admission } = await setup(t);
  const put = async () => ({ ok: false, error: { kind: "unsupported", message: "no atomic rename" } }) as const;
  const refused = { variant: "dismissed", reasonRef: "ticket_not_stored" };
  assert.deepEqual(await admission({ files: { put } })(), refused);
  assert.deepEqual(await admission({})(), refused);
  assert.equal((await readItemIntake(context, "item-1"))?.record.rejectionRef, "ticket_not_stored");
});

// Why: work on an old state of the repository would conflict or undo others' work, and nobody would know why.
test("a failed fetch refuses the start and keeps the reason", async (t) => {
  const { context, admission, texts } = await setup(t);
  await assert.rejects(
    admission({ updateSource: () => Promise.reject(new Error("the network is down")) })(),
    /the network is down/,
  );
  const refused = { variant: "dismissed", reasonRef: "source_update_failed" };
  assert.deepEqual(await admission({ updateSource: async () => ({ ok: false, error: "auth" }) })(), refused);
  assert.deepEqual(await admission({})(), refused);
  assert.deepEqual(await texts(), []);
  assert.equal((await readWork(context, "item-1"))?.intake?.baseRevision, null);
  await assert.rejects(admission({})("intake-unknown"), { type: "invalid_request", nonRetryable: true });
});
