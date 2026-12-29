// The admission of a ticket on PostgreSQL. Run by packages/platform-db/tests/postgres.sh.
import { afterEach, describe, expect, it, mock, spyOn } from "bun:test";
import { once } from "node:events";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { readItemIntake, readWork, submitIntake } from "@acharapakha/factory-platform-db";
import { closeLiveProjects, openProject, untrusted } from "@acharapakha/factory-platform-db/live-run";
import { temporalLog } from "@acharapakha/factory-testkit/temporal-log";
import { MockActivityEnvironment } from "@temporalio/testing";
import { type IntakeOptions, intakeActivities } from "../src/activities/index.ts";

const text = "Fix the login page";

async function setup() {
  const project = await openProject();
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
  const activities = (change: Partial<IntakeOptions>) =>
    intakeActivities({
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
  const admission = (change: Partial<IntakeOptions>) => {
    const prepare = activities(change)["intake.prepareAdmission.v1"];
    return (id = intakeId) => prepare({ projectId, intakeId: id });
  };
  const dismiss = (id = intakeId) =>
    activities({})["intake.dismissAdmission.v1"]({ projectId, intakeId: id, reason: "access_lost_again" });
  const texts = () =>
    project.asOwner(
      "select n.labels, encode(n.digest,'hex') as digest from public.artifacts a join public.content_nodes n on (n.project_id,n.id)=(a.project_id,a.id) where a.media_kind='ticket_objective' and a.project_id=$1",
      [projectId],
    );
  return { ...project, files, admission, dismiss, texts };
}

describe("admission", () => {
  afterEach(async () => {
    try {
      await closeLiveProjects();
    } finally {
      mock.restore();
    }
  });

  // Why: the first turn is built from the stored ticket, so an admitted item must have it, and its base must be fixed.
  it("an admission stores the ticket text and the fetched base once", async () => {
    const { context, files, admission, dismiss, texts } = await setup();
    // The text is missing when the store fails, so the item must not be admitted yet.
    await expect(
      admission({ files: { put: async () => ({ ok: false, error: { kind: "io", message: "full" } }) } })(),
    ).rejects.toThrow(/file store/);
    if ((await readItemIntake(context, "item-1"))?.record.disposition !== "observed") expect.unreachable();

    expect(await admission({})()).toStrictEqual({ variant: "admit" });
    // A retry must not move the base: another fetch could name a newer revision.
    const moved = async () => ({ ok: true, value: { repository: "repo-1", baseRevision: "b".repeat(40) } }) as const;
    expect(await admission({ updateSource: moved })()).toStrictEqual({ variant: "admit" });
    expect(await dismiss()).toStrictEqual({ variant: "admit" });
    const intake = await readItemIntake(context, "item-1");
    expect([intake?.repository, intake?.baseRevision]).toStrictEqual(["repo-1", "a".repeat(40)]);
    if (intake?.record.admittedItemId !== "item-1") expect.unreachable();
    const digest = digestBytes(Buffer.from(text));
    expect(await texts()).toStrictEqual([{ labels: untrusted("ticket-1"), digest: digest.slice(7) }]);
    expect(Buffer.from(files.get(digest) ?? []).toString()).toBe(text);
  });

  it("access failures hold the intake until dismissal, which keeps the first answer", async () => {
    const { admission, dismiss, context } = await setup();
    for (const error of ["auth_failed", "permission_denied"]) {
      const prepare = admission({ updateSource: async () => ({ ok: false, error }) });
      expect(await prepare()).toStrictEqual({ variant: "held", reasonRef: "repository_read" });
    }
    if ((await readItemIntake(context, "item-1"))?.record.disposition !== "observed") expect.unreachable();
    const refused = { variant: "dismissed", reasonRef: "access_lost_again" };
    expect<unknown>(await dismiss()).toStrictEqual(refused);
    expect<unknown>(await dismiss()).toStrictEqual(refused);
    expect<unknown>(await admission({})()).toStrictEqual(refused);
  });

  it("dismissal of a missing intake does not retry", async () => {
    const { dismiss } = await setup();
    await expect(dismiss("intake-unknown")).rejects.toMatchObject({ type: "invalid_request", nonRetryable: true });
  });

  it("dismissal retries a storage outage but stops after the worker loses access", async () => {
    const { dismiss, asOwner, projectId, ready } = await setup();
    ready.open = false;
    await expect(dismiss()).rejects.toMatchObject({ code: "unavailable", final: false });
    ready.open = true;
    await asOwner("update public.project_grants set state=2 where target_project_id=$1", [projectId]);
    await expect(dismiss()).rejects.toMatchObject({ type: "not_found", nonRetryable: true });
  });

  // Why: a store that can never keep the text would otherwise be asked again without an end, and the project stays taken.
  it("a ticket text that can't be stored refuses the start and keeps the reason", async () => {
    const { context, admission } = await setup();
    const put = async () => ({ ok: false, error: { kind: "unsupported", message: "no atomic rename" } }) as const;
    const refused = { variant: "dismissed", reasonRef: "ticket_not_stored" };
    expect<unknown>(await admission({ files: { put } })()).toStrictEqual(refused);
    expect<unknown>(await admission({})()).toStrictEqual(refused);
    if ((await readItemIntake(context, "item-1"))?.record.rejectionRef !== "ticket_not_stored") expect.unreachable();
  });

  // Why: work on an old state of the repository would conflict or undo others' work, and nobody would know why.
  it("a failed fetch refuses the start and keeps the reason", async () => {
    const { context, admission, texts } = await setup();
    await expect(admission({ updateSource: () => Promise.reject(new Error("the network is down")) })()).rejects.toThrow(
      /the network is down/,
    );
    const refused = { variant: "dismissed", reasonRef: "source_update_failed" };
    expect<unknown>(await admission({ updateSource: async () => ({ ok: false, error: "auth" }) })()).toStrictEqual(
      refused,
    );
    expect<unknown>(await admission({})()).toStrictEqual(refused);
    expect(await texts()).toStrictEqual([]);
    if ((await readWork(context, "item-1"))?.intake?.baseRevision !== null) expect.unreachable();
    await expect(admission({})("intake-unknown")).rejects.toMatchObject({
      type: "invalid_request",
      nonRetryable: true,
    });
  });

  // Why: Temporal gives up a try whose worker it no longer hears and starts another, also in the same worker. Two Git
  // programs would then work on one copy.
  it("a second try waits for the update that still runs, and a long one shows that it is alive", async () => {
    const { admission } = await setup();
    const began = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const end = Promise.withResolvers<void>();
    let running = 0;
    let tries = 0;
    const admit = admission({
      async updateSource() {
        running += 1;
        expect(running, "two updates run at once").toBe(1);
        began[tries++]?.resolve();
        if (tries === 1) await end.promise;
        running -= 1;
        if (tries === 1) throw new Error("the network is down");
        return { ok: true, value: { repository: "repo-1", baseRevision: "a".repeat(40) } };
      },
    });
    const activity = new MockActivityEnvironment({}, { logger: temporalLog });
    // Only the heartbeat is driven by hand: the database needs its own timers.
    const beats = spyOn(globalThis, "setInterval");
    const first = expect(activity.run(() => admit())).rejects.toThrow(/the network is down/);
    await began[0]?.promise;
    const beat = beats.mock.calls[0]?.[0];
    if (typeof beat !== "function") expect.unreachable();
    const second = admit();
    // The first one is sent before the work, so only a later one shows that they go on.
    const alive = once(activity, "heartbeat");
    beat();
    await alive;
    if (tries !== 1) expect.unreachable();
    end.resolve();
    await first;
    expect(await second).toStrictEqual({ variant: "admit" });
  });
});
