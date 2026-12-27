import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import { build } from "vite";
import { createBoardController, type ReadResult, scenarioSource } from "../src/page/client.ts";
import { evaluateQueue, inProgressText, queueOf } from "../src/page/view.ts";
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

test("the client exposes only the controller and scenario factories at runtime", async () => {
  assert.deepEqual(Object.keys(await import("../src/page/client.ts")), ["createBoardController", "scenarioSource"]);
});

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
  assert.equal(holdNextBoard, false);
  const snapshots: ReturnType<typeof controller.getSnapshot>[] = [];
  controller.subscribe(() => snapshots.push(controller.getSnapshot()));
  source.signOut("WXYZ-2345");
  assert.ok(snapshots.length > 0, "sign-out is immediate");
  held.resolve({ ok: true, value: sampleBoard(), at: new Date(BASE_NOW).toISOString() });
  await flush();
  await clock.tick(10_000);
  for (const snapshot of snapshots) {
    assert.deepEqual(snapshot.connection, { state: "signed_out", ended: true });
    assert.equal(snapshot.queue.queue, undefined);
  }

  controller.stop();
  assert.equal(clock.pendingCount, 0);
});

test("sign-out waits for confirmation and clears the project without losing the item address", async (t) => {
  const source = scenarioSource({ initial: { board: sampleBoard() } });
  const controller = createBoardController(source, fakeClock());
  t.after(() => controller.stop());
  controller.setItemId("item-1");
  controller.start();
  await flush();
  const failure = t.mock.method(source, "endSession", async () => false);
  assert.equal(await controller.signOut(), false);
  assert.equal(controller.getSnapshot().connection.state, "shown");
  failure.mock.restore();
  assert.equal(await controller.signOut(), true);
  assert.deepEqual(controller.getSnapshot().connection, { state: "signed_out", ended: true });
  assert.equal(controller.getSnapshot().itemId, "item-1");
  assert.deepEqual(await source.read({ kind: "board" }, new AbortController().signal), {
    ok: false,
    problem: "signed_out",
  });
});

// A rejected detail read must invalidate the whole session, including another read already in flight.
test("an approval refused by the session clears the item and cancels its usage read", async () => {
  const clock = fakeClock();
  let usageSignal: AbortSignal | undefined;
  const source = scenarioSource({
    initial: { board: sampleBoard(), approvals: { "appr-2": { ok: false, problem: "signed_out" } } },
    intercept: async (query, signal) => {
      if (query.kind !== "usage") return undefined;
      usageSignal = signal;
      return new Promise(() => {});
    },
  });
  const controller = createBoardController(source, clock);
  controller.setItemId("item-2");
  controller.start();
  await flush();
  assert.equal(controller.getSnapshot().connection.state, "signed_out");
  assert.deepEqual(controller.getSnapshot().approvals, {});
  assert.ok(usageSignal?.aborted);
  controller.stop();
  assert.equal(clock.pendingCount, 0);
});

test("board polling survives a timeout, a late success and a rejected promise", async () => {
  const clock = fakeClock();
  const held = Promise.withResolvers<ReadResult<"board">>();
  let attempts = 0;
  const source = scenarioSource({
    initial: { board: sampleBoard() },
    intercept: async ({ kind }) => {
      if (kind !== "board") return;
      attempts += 1;
      if (attempts === 1) return held.promise;
      if (attempts === 2) throw new Error("offline");
      return undefined;
    },
  });
  const controller = createBoardController(source, clock);
  controller.start();
  await clock.tick(15_000);
  assert.deepEqual(controller.getSnapshot().connection, { state: "failed", problem: "offline" });
  held.resolve({ ok: true, value: sampleBoard(), at: new Date(BASE_NOW).toISOString() });
  await flush();
  assert.equal(controller.getSnapshot().connection.state, "failed");
  await clock.tick(5_000);
  assert.equal(attempts, 2);
  await clock.tick(5_000);
  assert.equal(controller.getSnapshot().connection.state, "shown");
  controller.stop();
});

test("a new project with matching IDs and revisions inherits neither approval nor late usage", async () => {
  const clock = fakeClock();
  const held = Promise.withResolvers<ReadResult<"usage">>();
  let first = true;
  const source = scenarioSource({
    initial: { board: sampleBoard(), approvals: { "appr-2": sampleApprovalDetail() } },
    intercept: async ({ kind }) => {
      if (kind !== "usage" || !first) return undefined;
      first = false;
      return held.promise;
    },
  });
  const controller = createBoardController(source, clock);
  controller.setItemId("item-2");
  controller.start();
  await flush();
  const approval = () => Object.values(controller.getSnapshot().approvals)[0];
  assert.equal(approval()?.state, "read");
  const states: string[] = [];
  controller.subscribe(() => states.push(approval()?.state ?? "absent"));
  source.set({ board: { ...sampleBoard(), projectId: "proj-2" } });
  await flush();
  held.resolve({ ok: true, value: sampleUsage, at: new Date(BASE_NOW).toISOString() });
  await flush();
  assert.equal(controller.getSnapshot().usage.state, "unreadable");
  assert.equal(approval()?.state, "unreadable");
  assert.ok(!states.includes("read"), "no old approval even while the new answer loads");
  controller.stop();
});

test("stopping clears private data and restarting publishes the current time before the next answer", async () => {
  const clock = fakeClock();
  const source = scenarioSource({
    initial: {
      board: sampleBoard(),
      approvals: { "appr-2": sampleApprovalDetail() },
      usage: { "item-2": sampleUsage },
    },
  });
  const controller = createBoardController(source, clock);
  controller.setItemId("item-2");
  controller.start();
  await flush();
  assert.equal(controller.getSnapshot().usage.state, "read");
  controller.stop();
  assert.equal(controller.getSnapshot().connection.state, "loading");
  assert.deepEqual(controller.getSnapshot().approvals, {});
  assert.equal(controller.getSnapshot().usage.state, "loading");
  source.signOut();
  controller.setItemId(undefined);
  clock.jump(60_000);
  controller.start();
  assert.equal(controller.getSnapshot().now, clock.now());
  await flush();
  assert.equal(controller.getSnapshot().connection.state, "signed_out");
  assert.deepEqual(controller.getSnapshot().approvals, {});
  assert.equal(controller.getSnapshot().usage.state, "loading");
  controller.stop();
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
  controller.setItemId("item-2");
  await flush();
  const approvalReads = () => source.reads.filter((q) => q.kind === "approval").length;
  assert.equal(approvalReads(), 1);
  const initialReads = source.reads.filter((q) => q.kind === "board").length;
  assert.equal(initialReads, 1);

  controller.setVisible(false);
  await clock.tick(60_000);
  assert.equal(source.reads.filter((q) => q.kind === "board").length, 1, "no board polls while hidden");
  assert.equal(approvalReads(), 1, "no approval polls while hidden");

  // Simulate sleeping tab returning 2 hours later while the next read fails.
  source.update({ board: { ok: false, problem: "no_answer" } }, false);
  clock.jump(2 * 3_600_000);
  controller.setVisible(true);
  // Immediately after visibilitychange, `now` has already advanced before the read resolves.
  assert.equal(controller.getSnapshot().now, BASE_NOW + 60_000 + 2 * 3_600_000);
  await flush();
  assert.equal(approvalReads(), 2, "resume incomplete approval immediately");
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
  const approvals = () => Object.values(controller.getSnapshot().approvals);
  assert.deepEqual(approvals()[0], { state: "loading" });

  // Scripted replacement arrives via `changes()` while the old approval read is still pending.
  source.update({
    board: sampleBoard({ approvals: [openApproval({ scopeDigest: DIGEST_B, decidable: true })] }),
    approvals: { "appr-2": sampleApprovalDetail({ scopeDigest: DIGEST_B, decidable: false }) },
  });
  await flush();
  assert.equal(abortedFirst, true, "superseded approval read was aborted");

  const firstB = approvals()[0];
  assert.equal(firstB?.state, "read");
  if (firstB?.state === "read") assert.equal(firstB.detail.decidable, false);

  // Late reply for digest A resolves now and must be ignored.
  held.resolve({
    ok: true,
    value: sampleApprovalDetail({ scopeDigest: DIGEST_A }),
    at: new Date(BASE_NOW).toISOString(),
  });
  await flush();
  assert.deepEqual(approvals(), [firstB]);

  // Because board says decidable=true while detail says decidable=false, controller retries after 5s.
  source.update({ approvals: { "appr-2": sampleApprovalDetail({ scopeDigest: DIGEST_B, decidable: true }) } }, false);
  await clock.tick(5_000);
  const wholeB = approvals()[0];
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

  const previous = controller.getSnapshot().usage;
  const duringRefresh: (typeof previous)[] = [];
  controller.subscribe(() => duringRefresh.push(controller.getSnapshot().usage));
  // Item advances to revision 2 and usage fails: previous numbers are cleared and not retried.
  source.update({
    board: sampleBoard({ revision2: "2" }),
    usage: { "item-2": { ok: false, problem: "no_answer" } },
  });
  await flush();
  assert.equal(source.reads.filter((q) => q.kind === "usage").length, 2);
  assert.deepEqual(duringRefresh[0], previous, "keep the timestamped reading while the new step loads");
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
    intercept: async (query, signal) => {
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

// The board may return first when the page wakes up. The tracker timestamp is still young.
test("a fresh board cannot renew the queue after two minutes out of sight", async (t) => {
  const clock = fakeClock();
  const held = Promise.withResolvers<ReadResult<"queue">>();
  const queue = sampleQueue();
  const source = scenarioSource({
    initial: { board: sampleBoard(), queue },
    intercept: async ({ kind }) => (kind === "queue" && clock.now() > BASE_NOW ? held.promise : undefined),
  });
  const controller = createBoardController(source, clock);
  t.after(() => controller.stop());
  function page() {
    const { connection, queue, now } = controller.getSnapshot();
    assert.equal(connection.state, "shown");
    assert.ok(Date.parse(connection.board.asOf) > now - 60_000);
    assert.ok(queue.queue);
    return evaluateQueue(queue.queue, { boardFresh: true, readAt: queue.readAt, failed: queue.failed, now });
  }
  controller.start();
  await flush();
  assert.equal(page()?.ready[0]?.state, "ready");
  controller.setVisible(false);
  clock.jump(120_000);
  const at = new Date(clock.now()).toISOString();
  source.update({ board: sampleBoard({ asOf: at }) }, false);
  controller.setVisible(true);
  await flush();
  assert.equal(page()?.ready[0]?.state, "was_ready");
  assert.equal(page()?.current, false);
  held.resolve({ ok: true, value: queue, at });
  await flush();
  assert.equal(page()?.ready[0]?.state, "ready");
});

const refused = { ok: false, problem: "login_refused" } as const;

function checkRefusal(controller: ReturnType<typeof createBoardController>) {
  const snapshot = controller.getSnapshot();
  assert.deepEqual(snapshot.connection, { state: "failed", problem: "login_refused" });
  assert.equal(snapshot.itemId, undefined);
  assert.deepEqual(snapshot.approvals, {});
  assert.deepEqual(snapshot.usage, { state: "loading" });
  assert.deepEqual(snapshot.queue, { failed: false, refreshing: false });
}

test("a late board answer cannot clear a refused queue login", async (t) => {
  const held = Promise.withResolvers<ReadResult<"board">>();
  const board = sampleBoard();
  const queue = sampleQueue();
  let hold = false;
  let pending: AbortSignal | undefined;
  const source = scenarioSource({
    initial: { board, queue },
    intercept: async ({ kind }, signal) => {
      if (kind !== "board" || !hold) return;
      hold = false;
      pending = signal;
      return held.promise;
    },
  });
  const controller = createBoardController(source, fakeClock());
  t.after(() => controller.stop());
  controller.start();
  await flush();
  assert.equal(controller.getSnapshot().queue.queue, queue);
  hold = true;
  source.update({ queue: refused });
  await flush();
  checkRefusal(controller);
  assert.ok(pending?.aborted);
  held.resolve({ ok: true, value: board, at: board.asOf });
  await flush();
  checkRefusal(controller);
  // Why: the queue isn't asked on the page of an item, and opening one made an old board look current again.
  controller.setItemId("item-1");
  const fresh = sampleBoard({ revision2: "2" });
  source.update({ board: fresh, queue: { ok: false, problem: "no_answer" } }, "board");
  await flush();
  checkRefusal(controller);
  controller.stop();
  controller.start();
  await flush();
  checkRefusal(controller);
  source.update({ queue }, "queue");
  await flush();
  assert.deepEqual(controller.getSnapshot().connection, { state: "shown", board: fresh });
  assert.equal(controller.getSnapshot().itemId, "item-1");
});

test("a board login refusal drops an open item, its change and usage, and still allows sign-out", async (t) => {
  const clock = fakeClock();
  const source = scenarioSource({
    initial: {
      board: sampleBoard(),
      approvals: { "appr-2": sampleApprovalDetail() },
      usage: { "item-2": sampleUsage },
    },
  });
  const controller = createBoardController(source, clock);
  t.after(() => controller.stop());
  controller.setItemId("item-2");
  controller.start();
  await flush();
  assert.equal(Object.values(controller.getSnapshot().approvals)[0]?.state, "read");
  assert.equal(controller.getSnapshot().usage.state, "read");
  source.update({ board: refused });
  await flush();
  checkRefusal(controller);
  source.update({ board: { ok: false, problem: "no_answer" } }, false);
  await clock.tick(5_000);
  checkRefusal(controller);
  assert.equal(await controller.signOut(), true);
  assert.deepEqual(controller.getSnapshot().connection, { state: "signed_out", ended: true });
});

for (const kind of ["approval", "usage"] as const) {
  test(`a login refused on ${kind} cancels the other read and recovers even if the item is gone`, async (t) => {
    const clock = fakeClock();
    let pending: AbortSignal | undefined;
    const source = scenarioSource({
      initial: { board: sampleBoard(), approvals: { "appr-2": refused }, usage: { "item-2": refused } },
      intercept: async (query, signal) => {
        if (query.kind === "board" || query.kind === kind) return;
        pending = signal;
        return new Promise(() => {});
      },
    });
    const controller = createBoardController(source, clock);
    t.after(() => controller.stop());
    controller.setItemId("item-2");
    controller.start();
    await flush();
    checkRefusal(controller);
    assert.ok(pending?.aborted);
    controller.setItemId(undefined);
    source.update({ board: refused }, false);
    await clock.tick(5_000);
    checkRefusal(controller);
    const board = { ...sampleBoard({ approvals: [] }), items: [] };
    const missing = { ok: false, problem: "no_answer" } as const;
    source.update({ board, approvals: { "appr-2": missing }, usage: { "item-2": missing } }, false);
    await clock.tick(5_000);
    assert.deepEqual(controller.getSnapshot().connection, { state: "shown", board });
  });
}

test("a complete list with only healthy started tickets has no tickets left to do", () => {
  const { answer } = sampleQueue();
  assert.ok(answer);
  const tickets = answer.list.tickets.map((ticket) => ({ ...ticket, state: "started" as const }));
  const view = queueOf({ ...answer.list, tickets }, "linear", true);
  assert.equal(view.empty, true);
  assert.equal(view.inProgress, 2);
  assert.equal(queueOf({ ...answer.list, tickets, complete: false }, "linear", true).empty, false);
});

test("started tickets with unresolved dependencies need attention and cannot be started again", () => {
  const { answer } = sampleQueue();
  assert.ok(answer);
  for (const state of ["open", "cancelled", "unknown"] as const) {
    const tickets = answer.list.tickets.map((ticket, i) => ({
      ...ticket,
      state: "started" as const,
      ready: false,
      dependsOn: [{ key: state === "open" ? (i ? "EX-31" : "EX-33") : "EX-41", state }],
    }));
    const view = queueOf({ ...answer.list, tickets }, "linear", true);
    assert.deepEqual(
      view.startedIssues.map(({ key, state }) => [key, state]),
      [
        ["EX-31", "look"],
        ["EX-33", "look"],
      ],
    );
    assert.equal(view.ready.length, 0);
    assert.equal(view.empty, false);
    assert.equal(view.inProgress, 2);
    if (state === "open") assert.deepEqual(view.startedIssues[0]?.circle, ["EX-31", "EX-33"]);
    else assert.equal(view.startedIssues[0]?.blockers[0]?.state, "look");
  }
});

test("an incomplete or missing queue cannot give an exact zero in progress", () => {
  const { answer } = sampleQueue();
  assert.ok(answer);
  assert.equal(inProgressText(undefined), "unknown");
  assert.equal(inProgressText(queueOf({ ...answer.list, complete: false }, "linear", true)), "0 or more");
});
