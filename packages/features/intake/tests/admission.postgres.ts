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
      currentTicket: async () => null,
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
    if ((await readItemIntake(context, "item-1"))?.record.disposition !== "held") expect.unreachable();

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

  it("a retro without readable work ends with its reason and stores no text for an agent", async () => {
    const { admission, asOwner, context, projectId, texts } = await setup();
    await asOwner(
      "update public.intakes set ticket=jsonb_set(ticket,'{objective,nothingReadable}','true') where project_id=$1",
      [projectId],
    );
    const updateSource = async () => expect.unreachable("Nothing may be fetched");
    const ended = { variant: "dismissed", reasonRef: "retro_nothing_readable" };
    expect<unknown>(await admission({ updateSource })()).toStrictEqual(ended);
    expect<unknown>(await admission({ updateSource })()).toStrictEqual(ended);
    expect((await readItemIntake(context, "item-1"))?.record.disposition).toBe("dismissed");
    expect(await texts()).toStrictEqual([]);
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

  it("holds the same start until the store can keep its text", async () => {
    const { context, admission } = await setup();
    const put = async () => ({ ok: false, error: { kind: "unsupported", message: "no atomic rename" } }) as const;
    await expect(admission({ files: { put } })()).rejects.toThrow(/file store/);
    expect((await readItemIntake(context, "item-1"))?.record).toMatchObject({
      disposition: "held",
      rejectionRef: "ticket_not_stored",
    });
    expect(await admission({})()).toEqual({ variant: "admit" });
    expect((await readItemIntake(context, "item-1"))?.record.rejectionRef).toBeUndefined();
  });

  // Why: work on an old state of the repository would conflict or undo others' work, and nobody would know why.
  it("a failed fetch leaves the same intake ready to resume", async () => {
    const { context, admission, texts } = await setup();
    await expect(admission({ updateSource: () => Promise.reject(new Error("the network is down")) })()).rejects.toThrow(
      /the network is down/,
    );
    await expect(admission({ updateSource: async () => ({ ok: false, error: "auth" }) })()).rejects.toMatchObject({
      type: "unroutable",
    });
    expect(await texts()).toStrictEqual([]);
    expect((await readWork(context, "item-1"))?.intake?.baseRevision).toBeNull();
    expect(await admission({})()).toStrictEqual({ variant: "admit" });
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
