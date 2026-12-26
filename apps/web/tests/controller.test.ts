import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "vite";
import {
  approvalKey,
  createBoardController,
  type ReadQuery,
  type ReadResult,
  scenarioSource,
} from "../src/page/client.ts";
import {
  BASE_NOW,
  DIGEST_A,
  DIGEST_B,
  fakeClock,
  openApproval,
  sampleApprovalDetail,
  sampleBoard,
  sampleQueue,
  sampleUsage,
} from "./examples.ts";

const flush = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

// Why: sign-in must happen through the source without views touching HTTP, and a late read from before sign-out must not revive the old session.
test("controller handles sign-in, wrong codes, and discards a late read after sign-out", async () => {
  const clock = fakeClock();
  const held = Promise.withResolvers<ReadResult<"board">>();
  let holdNextBoard = false;
  const source = scenarioSource({
    initial: { board: sampleBoard(), queue: sampleQueue() },
    now: BASE_NOW,
    signInCode: "ABCD-EFGH",
    intercept: async (query) => {
      if (query.kind === "board" && holdNextBoard) {
        holdNextBoard = false;
        return held.promise;
      }
      return undefined;
    },
  });
  const controller = createBoardController(source, clock);
  controller.start();
  await flush();
  assert.deepEqual(controller.getSnapshot().connection, { state: "signed_out" });

  assert.deepEqual(await controller.signIn("WRONG"), { ok: false, problem: "wrong_code" });
  assert.deepEqual(await controller.signIn("abcd efgh"), { ok: true });
  await flush();
  assert.equal(controller.getSnapshot().connection.state, "shown");

  // Trigger a board read that hangs, sign out via another path, then resolve the old read late.
  holdNextBoard = true;
  await clock.tick(5_000);
  // Force a second sign-in attempt reset via retry while the first read is still pending.
  source.signOut("WXYZ-2345");
  controller.retry();
  await flush();
  assert.deepEqual(controller.getSnapshot().connection, { state: "signed_out" });
  held.resolve({ ok: true, value: sampleBoard(), at: new Date(BASE_NOW).toISOString() });
  await flush();
  assert.deepEqual(controller.getSnapshot().connection, { state: "signed_out" });

  controller.stop();
  assert.equal(clock.pendingCount, 0);
});

// Why: hidden tabs must stop polling; returning after an outage must update `now` at once before any reply, and failed refreshes keep the last board.
test("controller pauses board polling when hidden, refreshes clock on return, and keeps last board on failure", async () => {
  const clock = fakeClock();
  const source = scenarioSource({
    initial: { board: sampleBoard(), queue: sampleQueue() },
    now: BASE_NOW,
  });
  const controller = createBoardController(source, clock);
  controller.start();
  await flush();
  const initialReads = source.reads.filter((q) => q.kind === "board").length;
  assert.equal(initialReads, 1);

  controller.setVisible(false);
  await clock.tick(60_000);
  assert.equal(source.reads.filter((q) => q.kind === "board").length, 1, "no board polls while hidden");

  // Simulate sleeping tab returning 2 hours later while the next read fails.
  source.update({ board: { ok: false, problem: "no_answer" } }, false);
  clock.jump(2 * 3_600_000);
  controller.setVisible(true);
  // Immediately after visibilitychange, `now` has already advanced before the read resolves.
  assert.equal(controller.getSnapshot().now, BASE_NOW + 60_000 + 2 * 3_600_000);
  await flush();
  const afterFailure = controller.getSnapshot().connection;
  assert.equal(afterFailure.state, "shown");
  if (afterFailure.state === "shown") assert.equal(afterFailure.problem, "no_answer");

  controller.stop();
});

// Why: an approval whose digest changes while a read is in flight must discard the stale response, and an incomplete approval must retry until whole.
test("controller retries incomplete approvals and discards a late reply when the request is replaced", async () => {
  const clock = fakeClock();
  const held = Promise.withResolvers<ReadResult<"approval">>();
  let holdFirstApproval = true;
  let abortedFirst = false;

  const source = scenarioSource({
    initial: {
      board: sampleBoard(),
      approvals: { "appr-2": sampleApprovalDetail({ scopeDigest: DIGEST_A, decidable: false }) },
      usage: { "item-2": sampleUsage },
    },
    now: BASE_NOW,
    intercept: async (query, signal) => {
      if (query.kind === "approval" && holdFirstApproval) {
        holdFirstApproval = false;
        signal.addEventListener("abort", () => {
          abortedFirst = true;
        });
        return held.promise;
      }
      return undefined;
    },
  });

  const controller = createBoardController(source, clock);
  controller.setItemId("item-2");
  controller.start();
  await flush();
  const keyA = approvalKey("appr-2", DIGEST_A);
  assert.deepEqual(controller.getSnapshot().approvals[keyA], { state: "loading" });

  // Scripted replacement arrives via `changes()` while the old approval read is still pending.
  source.update({
    board: sampleBoard({ approvals: [openApproval({ scopeDigest: DIGEST_B, decidable: true })] }),
    approvals: { "appr-2": sampleApprovalDetail({ scopeDigest: DIGEST_B, decidable: false }) },
  });
  await flush();
  assert.equal(abortedFirst, true, "superseded approval read was aborted");

  const keyB = approvalKey("appr-2", DIGEST_B);
  const firstB = controller.getSnapshot().approvals[keyB];
  assert.equal(firstB?.state, "read");
  if (firstB?.state === "read") assert.equal(firstB.detail.decidable, false);

  // Late reply for digest A resolves now and must be ignored.
  held.resolve({
    ok: true,
    value: sampleApprovalDetail({ scopeDigest: DIGEST_A }),
    at: new Date(BASE_NOW).toISOString(),
  });
  await flush();
  assert.equal(controller.getSnapshot().approvals[keyA], undefined);

  // Because board says decidable=true while detail says decidable=false, controller retries after 5s.
  source.update({ approvals: { "appr-2": sampleApprovalDetail({ scopeDigest: DIGEST_B, decidable: true }) } }, false);
  await clock.tick(5_000);
  const wholeB = controller.getSnapshot().approvals[keyB];
  assert.equal(wholeB?.state, "read");
  if (wholeB?.state === "read") assert.equal(wholeB.detail.decidable, true);

  // Once whole, no further approval polls occur.
  const readsBefore = source.reads.filter((q) => q.kind === "approval").length;
  await clock.tick(20_000);
  assert.equal(source.reads.filter((q) => q.kind === "approval").length, readsBefore);

  controller.stop();
});

// Why: usage reads cost a sum over all turns; the board list must never ask, and an item must ask once per step only.
test("controller reads usage only on an open item, once per step, and clears it on failure without retrying", async () => {
  const clock = fakeClock();
  const source = scenarioSource({
    initial: {
      board: sampleBoard(),
      approvals: { "appr-2": sampleApprovalDetail() },
      usage: { "item-2": sampleUsage },
      queue: sampleQueue(),
    },
    now: BASE_NOW,
  });

  const controller = createBoardController(source, clock);
  controller.start();
  await flush();
  assert.equal(source.reads.filter((q) => q.kind === "usage").length, 0, "board list reads no usage");

  controller.setItemId("item-2");
  await flush();
  assert.equal(source.reads.filter((q) => q.kind === "usage").length, 1);
  assert.equal(controller.getSnapshot().usage.state, "read");

  // Multiple board polls on the same revision must not trigger another usage read.
  await clock.tick(15_000);
  assert.equal(source.reads.filter((q) => q.kind === "usage").length, 1);

  // Item advances to revision 2 and usage fails: previous numbers are cleared and not retried.
  source.update({
    board: sampleBoard({ revision2: "2" }),
    usage: { "item-2": { ok: false, problem: "no_answer" } },
  });
  await flush();
  assert.equal(source.reads.filter((q) => q.kind === "usage").length, 2);
  assert.deepEqual(controller.getSnapshot().usage, { state: "unreadable" });

  await clock.tick(15_000);
  assert.equal(source.reads.filter((q) => q.kind === "usage").length, 2, "failed usage read is not retried");

  controller.stop();
});

// Why: queue polling belongs to the board overview, slows down to 10s (2s while asking), stops when hidden or on an item, and aborts in-flight reads on manual refresh.
test("controller manages queue cadence, manual refresh cancellation, and pauses on item pages or when hidden", async () => {
  const clock = fakeClock();
  const heldQueue = Promise.withResolvers<ReadResult<"queue">>();
  let holdRegular = false;
  let regularAborted = false;
  let nowAsks = 0;

  const source = scenarioSource({
    initial: {
      board: sampleBoard(),
      queue: (askNow) => {
        if (askNow) {
          nowAsks += 1;
          return sampleQueue({ refreshFrom: new Date(BASE_NOW + 60_000).toISOString() });
        }
        return sampleQueue({ asking: false });
      },
    },
    now: BASE_NOW,
    intercept: async (query: ReadQuery, signal) => {
      if (query.kind === "queue" && !query.askNow && holdRegular) {
        holdRegular = false;
        signal.addEventListener("abort", () => {
          regularAborted = true;
        });
        return heldQueue.promise;
      }
      return undefined;
    },
  });

  const controller = createBoardController(source, clock);
  controller.start();
  await flush();
  assert.equal(controller.getSnapshot().queue.queue?.source, "linear");
  assert.equal(source.reads.filter((q) => q.kind === "queue").length, 1);

  // Start a regular poll at 10s that hangs, then press manual refresh.
  holdRegular = true;
  await clock.tick(10_000);
  controller.refreshQueue();
  assert.equal(regularAborted, true, "manual refresh aborts in-flight regular queue poll");
  await flush();
  assert.equal(nowAsks, 1);
  assert.equal(controller.getSnapshot().queue.refreshFrom, new Date(BASE_NOW + 60_000).toISOString());
  heldQueue.resolve({ ok: true, value: sampleQueue(), at: new Date(BASE_NOW).toISOString() });
  await flush();

  // Opening an item stops queue polling completely.
  const queueReadsBeforeItem = source.reads.filter((q) => q.kind === "queue").length;
  controller.setItemId("item-2");
  await clock.tick(30_000);
  assert.equal(source.reads.filter((q) => q.kind === "queue").length, queueReadsBeforeItem);

  controller.stop();
});

// Why: production bundles must omit scenario selection, invented answers and test credentials.
test("production page bundle omits scenarioSource", async () => {
  const built = await build({
    root: join(import.meta.dirname, ".."),
    configFile: false,
    logLevel: "error",
    build: { write: false, assetsInlineLimit: 0 },
  });
  const chunks = (Array.isArray(built) ? built : "output" in built ? [built] : [])
    .flatMap((part) => part.output)
    .flatMap((file) => (file.type === "chunk" && file.fileName.endsWith(".js") ? [file] : []));
  assert.ok(chunks.length > 0);
  const moduleIds = chunks.flatMap((chunk) => chunk.moduleIds);
  assert.equal(
    moduleIds.some((id) => id.includes("scenario-source")),
    false,
    "scenario-source.ts must not enter the production bundle",
  );
  const js = chunks.map((chunk) => chunk.code).join("\n");
  assert.equal(js.includes("signInCode"), false);
});
