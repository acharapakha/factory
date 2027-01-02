import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { PassThrough } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { validateLogicalTurn, validateProjectId, validateWorkStatus } from "@acharapakha/factory-contracts";
import { statusSentence } from "@acharapakha/factory-contracts/words";
import { EXACT_LIMITS, type Scanner } from "@acharapakha/factory-platform/scan";
import { StorageRefusal } from "@acharapakha/factory-platform-db";
import { aFence } from "@acharapakha/factory-testkit";
import { liveAnswers, Refusal } from "../src/activities/host/index.ts";
import { type HostQuestions, outputBuffer, serveHostQuestions } from "../src/api/index.ts";
import { callTool, email, execution, fixtureHost, hash, scope } from "./host-fixture.ts";
import { closeLiveOutputs, streamText, textTurn } from "./live-output.ts";
import { Observer } from "./turn-observer.ts";

const { fence } = execution;
const key = randomBytes(32).toString("base64url");
const labels = { untrusted: true, sensitive: false, uSources: ["ticket"], sSources: [] };
const identity = { logicalTurn: execution.logicalTurn, publicationSlot: 0 };
const bind = {
  projectId: scope.projectId,
  fence,
  assemblyDigest: hash("assembly"),
  tokenHash: hash("token"),
} as const;
const journal = {
  projectId: scope.projectId,
  runId: fence.runId,
  logicalTurn: execution.logicalTurn,
  originalAttemptId: fence.attemptId,
  fence,
};
const origin = { batchId: execution.batchId, turnContentDigest: execution.turnContentDigest };
const used = {
  runId: fence.runId,
  generation: 1,
  turn: 1,
  newInputTokens: 15,
  cachedInputTokens: 1000,
  outputTokens: 20,
};
const policy = { protectedPaths: ["**/policy/**"], labels, branch: "factory/item" };

async function open(cleanups: AsyncDisposableStack, change: Partial<HostQuestions> = {}, answerMs = 30_000) {
  const asked: string[] = [];
  const host: HostQuestions = {
    binding: async () => "bound",
    original: async () => origin,
    policy: async () => policy,
    turn: async () => execution,
    staged: async () => [identity],
    ended: async ({ runIds }) => runIds.slice(0, 1),
    open: async () => true,
    used: async () => true,
    ...change,
  };
  const noting = <Q, A>(name: string, answer: (question: Q) => Promise<A>) => {
    return (question: Q) => {
      asked.push(name);
      return answer(question);
    };
  };
  const server = await serveHostQuestions(
    {
      binding: noting("binding", host.binding),
      original: noting("original", host.original),
      policy: noting("policy", host.policy),
      turn: noting("turn", host.turn),
      staged: noting("staged", host.staged),
      ended: noting("ended", host.ended),
      open: noting("open", host.open),
      ...(host.checked && { checked: noting("checked", host.checked) }),
      ...(host.allowance && { allowance: noting("allowance", host.allowance) }),
      ...(host.remarks && { remarks: noting("remarks", host.remarks) }),
      ...(host.handoffs && { handoffs: noting("handoffs", host.handoffs) }),
      ...(host.keepQuestion && { keepQuestion: noting("keepQuestion", host.keepQuestion) }),
      used: noting("used", host.used),
    },
    key,
    0,
    { headers: 30_000, request: 30_000, answer: answerMs },
  );
  cleanups.defer(() => server.close());
  return { ...server, asked, live: liveAnswers({ url: server.url, key }) };
}
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });

function stubHost(change: Partial<HostQuestions> = {}) {
  const asked: string[] = [];
  const base: HostQuestions = {
    binding: async () => "bound",
    original: async () => origin,
    policy: async () => policy,
    turn: async () => execution,
    staged: async () => [identity],
    ended: async ({ runIds }) => runIds.slice(0, 1),
    open: async () => true,
    used: async () => true,
    ...change,
  };
  const note =
    <Q, A>(name: string, fn: (question: Q) => Promise<A>) =>
    (question: Q) => {
      asked.push(name);
      return fn(question);
    };
  const host: HostQuestions = {
    binding: note("binding", base.binding),
    original: note("original", base.original),
    policy: note("policy", base.policy),
    turn: note("turn", base.turn),
    staged: note("staged", base.staged),
    ended: note("ended", base.ended),
    open: note("open", base.open),
    checked: note("checked", async () => true as const),
    used: note("used", base.used),
  };
  return { host, asked };
}

type Output = Parameters<NonNullable<HostQuestions["output"]>>[0];

async function observeText(messages: string[][], waitFor: number, provider?: string) {
  const questions: Output[] = [];
  const buffer = outputBuffer();
  const ready = Promise.withResolvers<void>();
  const f = await streamText(
    {
      ...stubHost().host,
      async output(update) {
        questions.push(update);
        buffer.publish(update);
        if (questions.length === waitFor) ready.resolve();
        return true;
      },
    },
    messages,
    execution,
    provider,
  );
  const snapshot = () => buffer.read(scope.projectId, fence.runId, execution);
  return { ...f, snapshot, questions, ready: ready.promise };
}

async function runningCommand(command: string, scanner?: Scanner, memoryLimit = false) {
  const f = await observeText([["Starting now."]], 1);
  if (scanner) {
    const sink = f.options.output(f.receipt);
    f.options.output = () => ({ ...sink, scanner });
  }
  const stdout = new PassThrough();
  const exec = f.options.containers.exec;
  f.options.containers.exec = async (...args) => {
    const result = await exec(...args);
    if (!result.ok || !args[2].argv.includes(command)) return result;
    const wait = memoryLimit
      ? async () => ({ ok: true, value: { exitCode: 137, oomKilledDuringExec: true } }) as const
      : result.value.wait;
    return { ok: true, value: { ...result.value, stdout, wait } };
  };
  const turn = f.run();
  await f.ready;
  const answer = callTool(f, command);
  let index = 1;
  async function next() {
    const deadline = Date.now() + 30_000;
    while (f.questions.length <= index && Date.now() < deadline) await sleep(10);
    const update = f.questions[index++];
    if (update?.state !== "command") expect.unreachable("No command snapshot arrived during the tool call");
    return update.snapshot;
  }
  return { ...f, stdout, turn, answer, next };
}

function observeReports(messages: string[][]) {
  const buffer = outputBuffer();
  const ready = Promise.withResolvers<void>();
  let received = 0;
  const observer = new Observer(undefined, ({ output, logicalTurn, fence }) => {
    if (!output) return;
    buffer.publish({ ...output, logicalTurn, fence });
    if (++received === messages.length) ready.resolve();
  });
  return { ...textTurn(messages, execution, observer), buffer, ready: ready.promise };
}

describe("questions", () => {
  let cleanups = new AsyncDisposableStack();
  afterEach(async () => {
    const pending = cleanups.move();
    cleanups = new AsyncDisposableStack();
    await pending.disposeAsync();
  });
  afterEach(closeLiveOutputs);
  // Why: A long command should be identifiable during silence and show completed lines before exit.
  it("streams a live command from silence through its last line and measured exit", async () => {
    const f = await runningCommand("echo\nhello");
    const silent = await f.next();
    expect(silent.view).toStrictEqual({
      variant: "visible",
      command: "echo hello",
      lines: [],
      partial: false,
      cut: false,
    });
    expect(silent.end).toBeNull();
    f.stdout.write("first\nsecond");
    expect(await f.next()).toMatchObject({ idleMs: 0, end: null, view: { lines: ["first"], partial: true } });
    f.stdout.write(" line\n");
    expect(await f.next()).toMatchObject({ end: null, view: { lines: ["first", "second line"], partial: false } });
    f.stdout.end("last");
    expect(await f.answer).toContain("Exit code 0");
    const done = await f.next();
    expect(done).toMatchObject({
      startedAt: silent.startedAt,
      view: { lines: ["first", "second line", "last"] },
      end: { reason: "exited", exitCode: 0 },
    });
    expect(done.end?.durationMs).toBeGreaterThanOrEqual(1500);
    f.finish();
    await f.turn;
  });

  // Why: A split value must stay private across both edges of the window, even after it scrolls out.
  it("withholds a live command before a cut and never resumes that command", async () => {
    let largestScan = 0;
    const f = await runningCommand("print", {
      async scan(bytes) {
        largestScan = Math.max(largestScan, bytes.length);
        return { ok: true, value: [] };
      },
    });
    await f.next();
    f.stdout.write(`${"old line\n".repeat(35000)}previous-`);
    expect(await f.next()).toMatchObject({ view: { variant: "visible", cut: true, partial: true } });
    expect(largestScan).toBe(8192 + 16 * EXACT_LIMITS.maxValueBytes);
    f.stdout.write(`bearer\n${"safe\n".repeat(1638)}`);
    expect((await f.next()).view).toStrictEqual({ variant: "withheld" });
    f.stdout.end("later line\n".repeat(30000));
    expect(await f.answer).toContain("Exit code 0");
    expect(await f.next()).toMatchObject({ end: { reason: "exited" }, view: { variant: "withheld" } });
    f.finish();
    await f.turn;
    expect(JSON.stringify(f.updates)).not.toMatch(/previous-|bearer|later line/);
    expect(f.errors).toStrictEqual([]);
  });

  // Why: A newline can split a protected value whose continuation has yet to reach the scanner.
  it("holds trailing long tokens until the output continues", async () => {
    const f = await runningCommand("print");
    await f.next();
    const encoded = Buffer.from("synthetic-protected-1").toString("base64");
    const lines = ["123456789012345", "1234567890123456", "another-long-token", `payload: ${encoded.slice(0, 24)}`];
    f.stdout.write(`${lines.join("\n")}\n`);
    expect((await f.next()).view).toMatchObject({ lines: ["123456789012345"], partial: true, cut: false });
    f.stdout.write("done now\n");
    expect((await f.next()).view).toMatchObject({ lines: [...lines, "done now"], partial: false });
    f.stdout.end();
    await f.answer;
    f.finish();
    await f.turn;
  });

  // Why: Running out of memory can truncate a protected value before its last byte.
  it("reports a cut instead of completing the last line after a memory limit", async () => {
    const f = await runningCommand("print", undefined, true);
    await f.next();
    f.stdout.end("first\nprevious-beare");
    await f.answer;
    expect(await f.next()).toMatchObject({
      view: { lines: ["first"], cut: true, partial: false },
      end: { reason: "memory_limit" },
    });
    f.finish();
    await f.turn;
  });

  // Why: The owner can display a bounded tail as plain lines without executing terminal escapes.
  it("keeps controls out of the command and its latest lines", async () => {
    const f = await runningCommand("echo\t\u200fhello\u001b");
    f.stdout.end(`${"old\n".repeat(25)}last\u009b\u001b[2J\u0007\u202e\n`);
    expect(await f.answer).toContain("Exit code 0");
    let snapshot = await f.next();
    if (!snapshot.end) snapshot = await f.next();
    expect(snapshot.view).toStrictEqual({
      variant: "visible",
      command: "echo  hello ",
      cut: true,
      partial: false,
      lines: [...Array<string>(19).fill("old"), "last  [2J  "],
    });
    f.finish();
    await f.turn;
  });

  // Why: A single long line has a readable tail only once the command finishes.
  it("keeps the end of a long final line without splitting a character", async () => {
    const f = await runningCommand("print");
    const tail = "a".repeat(8191);
    f.stdout.write(`prefix🌍${tail}`);
    let snapshot = await f.next();
    if (snapshot.view.variant === "visible" && !snapshot.view.partial) snapshot = await f.next();
    expect(snapshot).toMatchObject({ end: null, view: { lines: [], partial: true } });
    f.stdout.end();
    await f.answer;
    expect((await f.next()).view).toMatchObject({ lines: [tail], cut: true, partial: false });
    f.finish();
    await f.turn;
  });

  // Why: Flattening a command can itself form a protected pattern before the observer sees it.
  it("checks the displayed command as well as the original", async () => {
    const f = await runningCommand("private\nphrase", {
      async scan(bytes) {
        if (!Buffer.from(bytes).includes("private phrase")) return { ok: true, value: [] };
        return {
          ok: true,
          value: [{ kind: "rule", rule: "example", startLine: 1, startColumn: 1, endLine: 1, endColumn: 5 }],
        };
      },
    });
    f.stdout.end("ordinary output\n");
    expect(await f.answer).toContain("ordinary output");
    expect((await f.next()).view).toStrictEqual({ variant: "withheld" });
    f.finish();
    await f.turn;
    expect(JSON.stringify(f.updates)).not.toContain("phrase");
    expect(f.errors).toStrictEqual([]);
  });

  async function timedScan(duration: number) {
    let now = 0;
    const clock = spyOn(performance, "now").mockImplementation(() => now);
    cleanups.defer(() => clock.mockRestore());
    let scannedAt = 0n;
    const f = await runningCommand("check", {
      async scan(bytes) {
        if (Buffer.from(bytes).toString() === "check") {
          now += duration;
          scannedAt ||= process.hrtime.bigint();
        }
        return { ok: true, value: [] };
      },
    });
    return { ...f, sinceScan: () => Number(process.hrtime.bigint() - scannedAt) / 1_000_000 };
  }

  // Why: A synchronous scan can finish after the deadline before the timeout callback gets to run.
  it("discards a clean result that took five seconds to compute", async () => {
    const f = await timedScan(5000);
    expect((await f.next()).view).toEqual({ variant: "unavailable" });
    f.stdout.end();
    await f.answer;
    f.finish();
    await f.turn;
  });

  // Why: Repeated expensive scans share the command's event loop and can delay its answer.
  it("waits ten times the scan duration before observing new output", async () => {
    const f = await timedScan(200);
    await f.next();
    f.stdout.write("progress\n");
    expect((await f.next()).view).toMatchObject({ lines: ["progress"] });
    expect(f.sinceScan()).toBeGreaterThanOrEqual(2000);
    f.stdout.end();
    await f.answer;
    f.finish();
    await f.turn;
  });

  // Why: A scanner that ignores cancellation must neither freeze the view nor hold up the tool.
  it("reports an unavailable command when the scanner never answers", async () => {
    const f = await runningCommand("check", {
      async scan(bytes) {
        if (Buffer.from(bytes).toString() === "check") await new Promise(() => {});
        return { ok: true, value: [] };
      },
    });
    f.stdout.end("ordinary output");
    expect(await f.answer).toContain("ordinary output");
    const snapshot = await f.next();
    expect(snapshot.view).toStrictEqual({ variant: "unavailable" });
    f.finish();
    await f.turn;
    expect(f.errors).toStrictEqual([]);
  });

  describe("", () => {
    let resources: AsyncDisposableStack;
    let listener: Awaited<ReturnType<typeof open>>;
    beforeEach(async () => {
      resources = new AsyncDisposableStack();
      listener = await open(resources);
    });
    afterEach(() => resources.disposeAsync());

    // Why: the host's checks of the live run are only as good as the answers that reach it.
    it("the host gets the answers of the store", async () => {
      const { live } = listener;
      expect(await live.binding(bind)).toBe("bound");
      expect(await live.original(journal)).toStrictEqual(origin);
      expect(await live.policy(execution)).toStrictEqual(policy);
      expect(await live.turn({ ...execution, batchId: "other" })).toStrictEqual(execution);
      expect(await live.staged(execution)).toStrictEqual([identity]);
      const runIds = [fence.runId, aFence({ runId: "other" }).runId];
      expect(await live.ended({ projectId: scope.projectId, runIds })).toStrictEqual([fence.runId]);
      expect(await live.open({ projectId: scope.projectId })).toBe(true);
    });

    // Why: every program of this machine can reach the port, also one that an agent started.
    it("nothing is asked for a caller without the key, from a web page or with another host name", async () => {
      const { url, asked } = listener;
      const path = `${url}/host/v1/binding`;
      if ((await fetch(path, { method: "POST", body: JSON.stringify(bind) })).status !== 401) expect.unreachable();
      if ((await post(path, bind, { authorization: `Bearer ${key.slice(1)}A` })).status !== 401) expect.unreachable();
      if ((await post(path, bind, { origin: "http://127.0.0.1" })).status !== 403) expect.unreachable();
      const other = await new Promise<number | undefined>((resolve, reject) => {
        const headers = { host: "example.invalid", authorization: `Bearer ${key}` };
        request(path, { method: "POST", headers }, (reply) => resolve(reply.resume().statusCode))
          .on("error", reject)
          .end(JSON.stringify(bind));
      });
      if (other !== 403) expect.unreachable();
      // `fetch` can't send two. Node keeps the first of them, so the second would go unseen.
      const { host, port } = new URL(url);
      const socket = connect(Number(port), "127.0.0.1");
      const body = JSON.stringify(bind);
      socket.end(
        `POST /host/v1/binding HTTP/1.1\r\nHost: ${host}\r\nHost: example.invalid\r\nAuthorization: Bearer ${key}\r\nConnection: close\r\nContent-Length: ${body.length}\r\n\r\n${body}`,
      );
      let twice = "";
      for await (const chunk of socket) twice += String(chunk);
      expect(twice).toMatch(/^HTTP\/1\.1 403 /);
      expect(asked).toStrictEqual([]);
    });

    // A valid report cannot succeed on a listener that has nowhere to keep it.
    it("a store without checked refuses even an empty report", async () => {
      const { url } = listener;
      if (
        (await post(`${url}/host/v1/checked`, { projectId: scope.projectId, runnerStart: 1, sequence: 1, passed: [] }))
          .status !== 400
      )
        expect.unreachable();
    });
  });

  it("the host sends what a turn used as numbers alone", async () => {
    const got: unknown[] = [];
    const { live } = await open(cleanups, {
      used: async (question) => {
        got.push(question);
        return true;
      },
    });
    expect(await live.used(used)).toBe(true);
    const split = { ...used, cacheWriteTokens: used.newInputTokens };
    expect(await live.used(split)).toBe(true);
    expect(got).toStrictEqual([used, split]);
  });

  it("checks a remark receipt only for a valid execution in the selected project", async () => {
    const received = mock(async (_question: { execution: typeof execution; reached?: true }) => true);
    const { live, url } = await open(cleanups, { remarks: received });
    expect(await live.remarks({ execution, reached: true })).toBe(true);
    expect(received.mock.calls).toEqual([[{ execution, reached: true }]]);
    const path = `${url}/host/v1/remarks`;
    expect((await post(path, { execution, reached: false })).status).toBe(400);
    expect((await post(path, { execution, reached: true, text: "outside data" })).status).toBe(400);
    expect(received).toHaveBeenCalledTimes(1);
  });

  it("takes handoff questions only for a valid execution and in their form", async () => {
    const kept = mock(async (_: object) => true as const);
    const asked = mock(async (_: object) => []);
    const { live, url } = await open(cleanups, { keepQuestion: kept, handoffs: asked });
    const question = {
      programStart: "start",
      typeOfWork: "decision",
      result: "failed",
      durationMs: 1,
      question: { name: "round_design", outcome: "timeout" },
    } as const;
    expect(await live.keepQuestion({ execution, question })).toBe(true);
    expect(kept.mock.calls).toEqual([[{ execution, question }]]);
    expect(await live.handoffs({ execution, handoffIds: ["one"] })).toStrictEqual([]);
    for (const [name, body] of [
      ["keepQuestion", { execution, question: { ...question, result: "great" } }],
      [
        "keepQuestion",
        { execution, question: { ...question, question: { name: "round_design", outcome: "raw error" } } },
      ],
      ["keepQuestion", { execution, question, running: false }],
      ["handoffs", { execution, handoffIds: [""] }],
    ] as const)
      expect((await post(`${url}/host/v1/${name}`, body)).status).toBe(400);
    expect([kept.mock.calls.length, asked.mock.calls.length]).toStrictEqual([1, 1]);
  });

  // Why: the answer decides whether a review may cost money a second time.
  it("the host asks whether its own turn may go on, and no other usage passes", async () => {
    const got: unknown[] = [];
    const { live } = await open(cleanups, {
      allowance: async (question) => {
        got.push(question);
        return question.used ? "allow" : "spend_unknown";
      },
    });
    const { runId, generation } = execution.fence;
    const own = { ...used, runId, generation, turn: execution.logicalTurn.logicalTurnSeq };
    expect(await live.allowance({ execution, used: own })).toBe("allow");
    expect(await live.allowance({ execution })).toBe("spend_unknown");
    await expect(live.allowance({ execution, used: { ...own, turn: own.turn + 1 } })).rejects.toThrow("no_live_answer");
    expect(got).toStrictEqual([{ execution, used: own }, { execution }]);
    const { live: older } = await open(cleanups);
    await expect(older.allowance({ execution })).rejects.toThrow("no_live_answer");
  });

  describe("", () => {
    let resources: AsyncDisposableStack;
    let listener: Awaited<ReturnType<typeof open>>;
    let pending: ReturnType<typeof Promise.withResolvers<true>>;
    let first: AbortController;
    beforeEach(async () => {
      resources = new AsyncDisposableStack();
      pending = Promise.withResolvers<true>();
      resources.defer(() => pending.resolve(true));
      first = new AbortController();
      listener = await open(resources, {
        used: () => {
          first.abort(new DOMException("Timed out", "TimeoutError"));
          return pending.promise;
        },
      });
    });
    afterEach(() => resources.disposeAsync());

    it("in-flight usage gets the same timeout as other live answers and retries on the same host", async () => {
      const { url, asked } = listener;
      const f = fixtureHost(undefined, undefined, undefined, resources);
      // Expire the first request only once the store has it. The retry gets a fresh signal.
      const timeout = AbortSignal.timeout;
      const deadlines = spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
        if (ms !== 200) return timeout(ms);
        return first.signal.aborted ? timeout(30_000) : first.signal;
      });
      resources.defer(() => deadlines.mockRestore());
      f.options.used = liveAnswers({ url, key, timeoutMs: 200 }).used;
      f.state.turn = async function* () {
        yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
        yield { type: "usage", inputTokens: 10, cachedTokens: 7, outputTokens: 2, quality: "exact" };
        yield { type: "turn.completed", stopReason: "end" };
      };
      const host = await f.open();
      await host.ready();
      if ((await host.run(execution)).variant !== "completed") expect.unreachable();
      expect(f.errors).toStrictEqual(["usage_store_failed"]);
      expect(asked).toStrictEqual(["used"]);
      expect(deadlines).toHaveBeenCalledWith(200);
      pending.resolve(true);
      await host.retryUsage();
      expect(asked).toStrictEqual(["used", "used"]);
    });
  });

  it("usage rejects counts past the storage limit and distinguishes permanent refusals from outages", async () => {
    const { live, asked } = await open(cleanups, {
      used: async ({ turn }) => {
        if (turn === 2) throw new StorageRefusal("attempt_superseded");
        if (turn === 3) throw new StorageRefusal("invalid_request");
        if (turn === 4) throw new Error("unavailable");
        return true;
      },
    });
    expect(await live.used({ ...used, outputTokens: 1e10 })).toBe(true);
    expect(await live.used({ ...used, atMost: true })).toBe(true);
    for (const cacheWriteTokens of [-1, 0.5, used.newInputTokens + 1])
      await expect(live.used({ ...used, cacheWriteTokens })).rejects.toThrow(Refusal);
    await expect(live.used({ ...used, outputTokens: 1e10 + 1 })).rejects.toThrow(Refusal);
    expect(asked).toStrictEqual(["used", "used"]);
    for (const turn of [2, 3]) await expect(live.used({ ...used, turn })).rejects.toThrow(Refusal);
    await expect(live.used({ ...used, turn: 4 })).rejects.toThrow(
      expect.toSatisfy(
        (error) => error instanceof Error && !(error instanceof Refusal) && error.message === "no_live_answer",
      ),
    );
  });

  // Malformed questions must end before the store.
  it("unknown paths, other methods, malformed and oversized questions are refused", async () => {
    const { url, asked } = await open(cleanups, { checked: async () => true });
    const checks = { projectId: scope.projectId, runnerStart: 1, sequence: 1, passed: [hash("check")] };
    for (const wrong of [
      { ...checks, extra: 1 },
      { ...checks, passed: ["invalid"] },
      { ...checks, runnerStart: 0 },
      { ...checks, sequence: 1.5 },
      { projectId: scope.projectId, passed: [] },
      { ...checks, passed: "bad" },
    ])
      if ((await post(`${url}/host/v1/checked`, wrong)).status !== 400) expect.unreachable();
    if ((await post(`${url}/host/v1/tokens`, execution)).status !== 400) expect.unreachable();
    if ((await post(`${url}/`, bind)).status !== 404) expect.unreachable();
    const get = await fetch(`${url}/host/v1/binding`, { headers: { authorization: `Bearer ${key}` } });
    if (get.status !== 404) expect.unreachable();
    if ((await post(`${url}/host/v1/binding`, "{")).status !== 400) expect.unreachable();
    if ((await post(`${url}/host/v1/binding`, { ...bind, extra: 1 })).status !== 400) expect.unreachable();
    const runs = { projectId: scope.projectId, runIds: [fence.runId] };
    for (const wrong of [
      { ...runs, extra: 1 },
      { ...runs, runIds: [""] },
      { ...runs, runIds: Array(101).fill("r") },
    ])
      if ((await post(`${url}/host/v1/ended`, wrong)).status !== 400) expect.unreachable();
    if ((await post(`${url}/host/v1/open`, runs)).status !== 400) expect.unreachable();
    // Only numbers and the run's ID may leave the runner this way.
    for (const wrong of [
      { ...used, text: "said" },
      { ...used, outputTokens: "20" },
      { ...used, turn: -1 },
      { ...used, atMost: false },
      runs,
    ])
      if ((await post(`${url}/host/v1/used`, wrong)).status !== 400) expect.unreachable();
    const large = await post(`${url}/host/v1/binding`, "x".repeat(300_000)).then(
      ({ status }) => status,
      () => 413, // The server may close the connection while the body is still on its way.
    );
    if (large !== 413) expect.unreachable();
    expect(asked).toStrictEqual([]);
  });

  // Why: a lost attempt must hear that it lost, and a failure of the store must not look like an answer or leak its text.
  it("a superseded attempt is told so, and any other failure is no answer", async () => {
    const { live, url } = await open(cleanups, {
      policy: async () => {
        throw new StorageRefusal("attempt_superseded");
      },
      original: async () => {
        throw new Error("secret row");
      },
    });
    await expect(live.policy(execution)).rejects.toMatchObject({ message: "attempt_superseded" });
    await expect(live.original(journal)).rejects.toMatchObject({ message: "no_live_answer" });
    const reply = await post(`${url}/host/v1/original`, journal);
    expect([reply.status, await reply.text()]).toStrictEqual([503, ""]);
  });

  // Why: the host takes "never given a batch" as leave to run the turn. A refusal or a lost answer that looked the same
  // would run a finished turn again.
  it("only an explicit answer says that a turn was never given a batch", async () => {
    const none = await open(cleanups, { original: async () => undefined });
    expect(await none.live.original(journal)).toBe(undefined);
    const refused = await open(cleanups, {
      original: async () => {
        throw new StorageRefusal("attempt_superseded");
      },
    });
    await expect(refused.live.original(journal)).rejects.toMatchObject({ message: "attempt_superseded" });
    const server = createServer((_request, reply) => reply.end("{}")).listen(0, "127.0.0.1");
    cleanups.defer(
      () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
    );
    await once(server, "listening");
    const address = server.address();
    if (!(address && typeof address === "object")) expect.unreachable();
    const { original } = liveAnswers({ url: `http://127.0.0.1:${address.port}`, key });
    await expect(original(journal)).rejects.toMatchObject({ message: "no_live_answer" });
  });

  // Why: a rule that was cut or changed on its way would let a push touch a protected file.
  it("an answer that is too long or no UTF-8 is no answer", async () => {
    const long = await open(cleanups, { policy: async () => ({ ...policy, protectedPaths: ["x".repeat(300_000)] }) });
    if ((await post(`${long.url}/host/v1/policy`, execution)).status !== 503) expect.unreachable();
    const text = Buffer.from(JSON.stringify({ answer: { ...policy, protectedPaths: ["privat?/**"] } }));
    text[text.indexOf("?")] = 0xff;
    const large = Buffer.from(JSON.stringify({ answer: { ...policy, branch: "x".repeat(300_000) } }));
    for (const body of [text, large]) {
      const server = createServer((_request, reply) => reply.end(body)).listen(0, "127.0.0.1");
      cleanups.defer(
        () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
      );
      await once(server, "listening");
      const address = server.address();
      if (!(address && typeof address === "object")) expect.unreachable();
      const live = liveAnswers({ url: `http://127.0.0.1:${address.port}`, key });
      await expect(live.policy(execution)).rejects.toMatchObject({ message: "no_live_answer" });
    }
  });

  // Why: a host that went on without an answer could let a stopped agent work on.
  it("the host gets an error when nobody answers, the answer is late or it is not one", async () => {
    const gone = await open(cleanups);
    await gone.close();
    await expect(gone.live.binding(bind)).rejects.toMatchObject({ message: "no_live_answer" });
    const slow = await open(cleanups, { binding: () => new Promise(() => {}) }, 20);
    // The address itself has to give up. The host would wait longer.
    if ((await post(`${slow.url}/host/v1/binding`, bind)).status !== 503) expect.unreachable();
    await expect(slow.live.binding(bind)).rejects.toMatchObject({ message: "no_live_answer" });
    const empty = await open(cleanups, { policy: async () => ({ ...policy, protectedPaths: [] }) });
    await expect(empty.live.policy(execution)).rejects.toMatchObject({ message: "no_live_answer" });
    for (const url of ["http://example.invalid:80", "http://127.0.0.1:80/x"])
      expect(() => liveAnswers({ url, key })).toThrow();
    for (const projectId of ["", "../other", "a/b"])
      expect(() => liveAnswers({ url: empty.url, key, projectId })).toThrow();
  });

  // Why: two projects can carry the same run ID, and usage has no project field. Routing must select each project's own
  // store, refuse unknown selectors and mismatched bodies before reaching any store, and disable the legacy path once
  // more than one project is served.
  it("multi-project listener routes same run ID separately, including usage, and refuses legacy or wrong selector", async () => {
    const p1 = scope.projectId;
    const p2 = "p-2";
    if (!validateProjectId(p2)) expect.unreachable();
    const turn2 = { projectId: p2, assignmentId: "assignment", logicalTurnSeq: 1 };
    if (!validateLogicalTurn(turn2)) expect.unreachable();
    const execution2 = { ...execution, logicalTurn: turn2 };
    const bind2 = { ...bind, projectId: p2 };
    const journal2 = { ...journal, projectId: p2, logicalTurn: turn2 };
    const policy2 = { ...policy, branch: "factory/second" };

    const used1: unknown[] = [];
    const used2: unknown[] = [];
    const s1 = stubHost({
      binding: async () => "bound",
      open: async () => true,
      used: async (u) => {
        used1.push(u);
        return true;
      },
    });
    const s2 = stubHost({
      binding: async () => "unbound",
      policy: async () => policy2,
      turn: async () => execution2,
      open: async () => false,
      used: async (u) => {
        used2.push(u);
        return true;
      },
    });

    await expect(serveHostQuestions(new Map(), key)).rejects.toThrow();
    await expect(serveHostQuestions(new Map([["../bad", s1.host]]), key)).rejects.toThrow();

    const server = await serveHostQuestions(
      new Map([
        [p1, s1.host],
        [p2, s2.host],
      ]),
      key,
    );
    cleanups.defer(() => server.close());

    const live1 = liveAnswers({ url: server.url, key, projectId: p1 });
    const live2 = liveAnswers({ url: server.url, key, projectId: p2 });

    expect(await live1.binding(bind)).toBe("bound");
    expect(await live2.binding(bind2)).toBe("unbound");
    expect(await live1.policy(execution)).toStrictEqual(policy);
    expect(await live2.policy(execution2)).toStrictEqual(policy2);
    expect(await live1.turn(execution)).toStrictEqual(execution);
    expect(await live2.turn(execution2)).toStrictEqual(execution2);
    expect(await live1.open({ projectId: p1 })).toBe(true);
    expect(await live2.open({ projectId: p2 })).toBe(false);
    expect(await live1.checked({ projectId: p1, runnerStart: 1, sequence: 1, passed: [hash("check")] })).toBe(true);
    expect(s1.asked.at(-1)).toBe("checked");
    // Same runId in both projects routes usage to each project's own store.
    const u1 = { ...used, outputTokens: 20 };
    const u2 = { ...used, outputTokens: 75 };
    expect(await live1.used(u1)).toBe(true);
    expect(await live2.used(u2)).toBe(true);
    expect(used1).toStrictEqual([u1]);
    expect(used2).toStrictEqual([u2]);

    // Refusals below must never reach either store.
    s1.asked.length = 0;
    s2.asked.length = 0;

    // Legacy unprefixed route is closed once more than one project is configured.
    const legacy = liveAnswers({ url: server.url, key });
    await expect(legacy.binding(bind)).rejects.toMatchObject({ message: "no_live_answer" });
    await expect(legacy.used(u1)).rejects.toMatchObject({ message: "no_live_answer" });
    if ((await post(`${server.url}/host/v1/binding`, bind)).status !== 404) expect.unreachable();
    if ((await post(`${server.url}/host/v1/used`, u1)).status !== 404) expect.unreachable();

    // Unknown or malformed selector is refused.
    const unknown = liveAnswers({ url: server.url, key, projectId: "p-unknown" });
    await expect(unknown.binding(bind)).rejects.toMatchObject({ message: "no_live_answer" });
    for (const path of [
      `/host/v1/projects/p-unknown/binding`,
      `/host/v1/projects/${p1}/binding/extra`,
      `/host/v1/projects/${p1}/`,
      `/host/v1/other/${p1}/binding`,
    ])
      expect((await post(`${server.url}${path}`, bind)).status, path).toBe(404);

    // Valid selector with a body naming another project is refused.
    for (const [question, body] of [
      ["binding", bind2],
      ["original", journal2],
      ["original", { ...journal, logicalTurn: turn2 }],
      ["policy", execution2],
      ["turn", execution2],
      ["staged", execution2],
      ["ended", { projectId: p2, runIds: [fence.runId] }],
      ["open", { projectId: p2 }],
      ["checked", { projectId: p2, runnerStart: 1, sequence: 1, passed: [] }],
    ] as const)
      expect((await post(`${server.url}/host/v1/projects/${p1}/${question}`, body)).status, question).toBe(400);
    await expect(live1.binding(bind2)).rejects.toMatchObject({ message: "no_live_answer" });
    expect([s1.asked, s2.asked]).toStrictEqual([[], []]);
  });

  // Why: single-project deployments keep the unprefixed route working until every caller binds a selector, while still
  // serving the prefixed path and refusing other projects.
  it("single-project map keeps both the project-selected and legacy routes", async () => {
    const p1 = scope.projectId;
    const p2 = "p-2";
    if (!validateProjectId(p2)) expect.unreachable();
    const usedCalls: unknown[] = [];
    const s1 = stubHost({
      used: async (u) => {
        usedCalls.push(u);
        return true;
      },
    });
    const server = await serveHostQuestions(new Map([[p1, s1.host]]), key);
    cleanups.defer(() => server.close());

    const selected = liveAnswers({ url: server.url, key, projectId: p1 });
    const legacy = liveAnswers({ url: server.url, key });
    expect(await selected.binding(bind)).toBe("bound");
    expect(await legacy.binding(bind)).toBe("bound");
    expect(await selected.used(used)).toBe(true);
    expect(await legacy.used(used)).toBe(true);
    if (usedCalls.length !== 2) expect.unreachable();

    s1.asked.length = 0;
    if ((await post(`${server.url}/host/v1/projects/${p2}/binding`, { ...bind, projectId: p2 })).status !== 404)
      expect.unreachable();
    if ((await post(`${server.url}/host/v1/binding`, { ...bind, projectId: p2 })).status !== 400) expect.unreachable();
    expect(s1.asked).toStrictEqual([]);

    // A plain HostQuestions listener without a project map only serves the legacy route.
    const plain = await open(cleanups);
    if ((await post(`${plain.url}/host/v1/projects/${p1}/binding`, bind)).status !== 404) expect.unreachable();
    expect(plain.asked).toStrictEqual([]);
  });

  // Even a plausible lowercase word is private unless the host knows it as a tool.
  it("only closed activity and timing samples reach the selected project's store", async () => {
    const calls: unknown[] = [];
    const accept = async (sample: unknown) => {
      calls.push(sample);
      return true as const;
    };
    const host = { ...stubHost().host, activity: accept, output: accept, timing: accept };
    const server = await serveHostQuestions(new Map([[scope.projectId, host]]), key);
    cleanups.defer(() => server.close());
    const path = `${server.url}/host/v1/projects/${scope.projectId}/`;
    const target = { logicalTurn: execution.logicalTurn, fence };
    const row = { sequence: 1, elapsedMs: 1, phase: "tool", tool: "run", call: 1, callCount: 1, status: "working" };
    const batch = { ...target, startedAtMs: 10, batch: 1, role: "writer", rows: [row] };
    const message = { sequence: 1, at: new Date().toISOString(), text: "hello", cut: false };
    const output = { ...target, state: "text", message };
    const timing = { ...target, startMs: 11, endMs: 12, toolMs: 1, callCount: 1, incomplete: false };
    for (const [name, sample] of [
      ["activity", batch],
      ["output", output],
      ["timing", timing],
    ] as const) {
      for (const extra of [
        { text: "private" },
        { fence: { ...fence, login: "private" } },
        { logicalTurn: { ...target.logicalTurn, projectId: "another" } },
      ])
        if ((await post(path + name, { ...sample, ...extra })).status !== 400) expect.unreachable();
      if ((await post(path + name, sample)).status !== 200) expect.unreachable();
    }
    for (const extra of [
      { role: "private" },
      { role: "reviewer", rows: [{ ...row, tool: "write_file" }] },
      { batch: 0 },
      { rows: [{ ...row, tool: "private" }] },
      { rows: [{ ...row, arguments: {} }] },
      { rows: [{ ...row, call: null }] },
      { rows: [row, row] },
      { rows: Array.from({ length: 33 }, (_, i) => ({ ...row, sequence: i + 1 })) },
    ])
      if ((await post(`${path}activity`, { ...batch, ...extra })).status !== 400) expect.unreachable();
    if ((await post(`${path}timing`, { ...timing, toolMs: "private" })).status !== 400) expect.unreachable();
    for (const extra of [{ tool: "run" }, { cut: 0 }, { sequence: 0 }, { text: "🌍".repeat(4097) }, { text: "\ud800" }])
      if ((await post(`${path}output`, { ...output, message: { ...message, ...extra } })).status !== 400)
        expect.unreachable();
    if ((await post(`${path}output`, { ...output, state: "withheld" })).status !== 400) expect.unreachable();
    expect(calls).toStrictEqual([batch, output, timing]);
  });

  // Usage names no project. The short address can close while the runner is still sending the report.
  it("the runner's project is selected after the upload", async () => {
    const { host, asked } = stubHost();
    const projects = new Map<string, HostQuestions>([[scope.projectId, host]]);
    const server = await serveHostQuestions(() => projects, key);
    cleanups.defer(() => server.close());
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const headers = { authorization: `Bearer ${key}`, expect: "100-continue" };
      const upload = request(`${server.url}/host/v1/used`, { method: "POST", headers }, (reply) =>
        resolve(reply.resume().statusCode),
      );
      upload.on("error", reject);
      upload.once("continue", () => {
        projects.set("p-2", host);
        upload.end(JSON.stringify(used));
      });
      upload.flushHeaders();
    });
    if (status !== 404) expect.unreachable();
    expect(asked).toStrictEqual([]);
  });

  // A question already being answered keeps its project, even when the short address moves to another one.
  it("runner routes follow the current projects without redirecting an outstanding question", async () => {
    const first = scope.projectId;
    const second = "p-2";
    const entered = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<boolean>();
    const one = stubHost({
      open: async () => {
        entered.resolve();
        return finish.promise;
      },
    });
    const two = stubHost({ open: async () => false });
    let projects = new Map<string, HostQuestions>();
    const server = await serveHostQuestions(() => projects, key);
    cleanups.defer(() => server.close());
    const question = (id: string, prefix = "") => post(`${server.url}/host/v1/${prefix}open`, { projectId: id });
    if ((await question(first)).status !== 404) expect.unreachable();
    projects = new Map([[first, one.host]]);
    if ((await question(second)).status !== 400) expect.unreachable();
    const pending = question(first);
    await entered.promise;
    projects.set(second, two.host);
    if ((await question(first)).status !== 404) expect.unreachable();
    if ((await question(first, `projects/${second}/`)).status !== 400) expect.unreachable();
    if ((await question(second, `projects/${second}/`)).status !== 200) expect.unreachable();
    projects.delete(first);
    if ((await question(first, `projects/${first}/`)).status !== 404) expect.unreachable();
    if ((await question(first)).status !== 400) expect.unreachable();
    expect(await (await question(second)).json()).toStrictEqual({ answer: false });
    finish.resolve(true);
    expect(await (await pending).json()).toStrictEqual({ answer: true });
    expect([one.asked, two.asked]).toStrictEqual([["open"], ["open", "open"]]);
  });

  it("only complete scanned messages reach the live window, clipped at a UTF-8 boundary", async () => {
    const prefix = "x".repeat(16_383);
    const full = `${prefix}🌍more`;
    const f = await observeText([["I will ", "look."], [full]], 2, "fragmented-example");
    f.options.fragmentedText = (provider) => provider === "fragmented-example";
    const scans: string[] = [];
    const sink = f.options.output(f.receipt);
    f.options.output = () => ({
      ...sink,
      scanner: {
        async scan(bytes) {
          scans.push(Buffer.from(bytes).toString());
          return { ok: true, value: [] };
        },
      },
    });
    const running = f.run();
    await f.ready;
    const snapshot = f.snapshot();
    f.finish();
    if ((await running).variant !== "completed") expect.unreachable();
    if (snapshot.state !== "text") expect.unreachable();
    expect(snapshot.messages.map(({ sequence, text, cut }) => [sequence, text, cut])).toStrictEqual([
      [1, "I will look.", false],
      [2, prefix, true],
    ]);
    // A pattern can start at the beginning of a piece, so each text is also scanned with line breaks.
    expect(scans).toStrictEqual(["I will look.", "I will \nlook.", `I will look.${full}`, `I will \nlook.\n${full}`]);
    expect(JSON.stringify(f.updates)).not.toMatch(/private-call|more/);
    expect([...f.errors, ...f.progress]).toStrictEqual([]);
  });

  it("whole messages from a provider with no text declaration stay separate", async () => {
    const f = await observeText([["First message.", "Second message."]], 2, "whole-example");
    const providers: string[] = [];
    f.options.fragmentedText = (provider) => {
      providers.push(provider);
      return false;
    };
    const running = f.run();
    await f.ready;
    const snapshot = f.snapshot();
    f.finish();
    if ((await running).variant !== "completed") expect.unreachable();
    expect(providers).toStrictEqual(["whole-example"]);
    if (snapshot.state !== "text") expect.unreachable();
    expect(snapshot.messages.map(({ text }) => text)).toStrictEqual(["First message.", "Second message."]);
  });

  for (const split of [false, true])
    it(`an account address in ${split ? "two messages" : "one message"} stops release before the observer`, async () => {
      const parts = split ? [[email.slice(0, 7)], [email.slice(7)]] : [[email]];
      const f = await observeText([...parts, ["later"]], parts.length);
      const running = f.run();
      await f.ready;
      expect(f.questions.map((q) => q.state)).toStrictEqual(split ? ["text", "withheld"] : ["withheld"]);
      if (f.snapshot().state !== "withheld") expect.unreachable();
      f.finish();
      // Only the independent final transcript check fails the turn.
      await expect(running).rejects.toMatchObject({ type: "turn_lost" });
      expect(JSON.stringify([f.updates, f.questions, f.errors, f.progress, f.advice])).not.toMatch(/@example|later/);
      if (!f.errors.includes("protected_value_shown")) expect.unreachable();
    });

  for (const fault of ["finding", "missing", "throw", "late", "hung"])
    it(`the pattern scanner cannot expose text or block the turn (${fault})`, async () => {
      const split = fault === "finding";
      const pieces = split ? [["first"], ["private line"]] : [["private line"]];
      const f = await observeText([...pieces, ["later"]], pieces.length);
      const sink = f.options.output(f.receipt);
      const started = Promise.withResolvers<AbortSignal | undefined>();
      const slow = Promise.withResolvers<{ ok: true; value: [] }>();
      f.options.output = () => ({
        ...sink,
        scanner: {
          async scan(bytes, signal) {
            if (split && Buffer.from(bytes).toString() !== "first\nprivate line") return { ok: true, value: [] };
            started.resolve(signal);
            if (fault === "throw") throw new Error("private line");
            if (fault === "hung" || fault === "late") return slow.promise;
            return {
              ok: true,
              value: [{ kind: "rule", rule: "example", startLine: 1, startColumn: 1, endLine: 2, endColumn: 2 }],
            };
          },
        },
      });
      if (fault === "missing") {
        Reflect.deleteProperty(sink, "scanner");
        f.options.output = () => sink;
      }
      const running = f.run();
      const signal = await (fault === "hung" ? started.promise : f.ready);
      if (fault === "late") slow.resolve({ ok: true, value: [] });
      const before = f.snapshot();
      f.finish();
      if ((await running).variant !== "completed") expect.unreachable();
      if (fault === "hung") if (!signal?.aborted) expect.unreachable();
      expect(before.state).toBe(split ? "withheld" : fault === "hung" ? "none" : "unavailable");
      expect(before.messages).toStrictEqual([]);
      expect(JSON.stringify([f.updates, f.questions, f.errors, f.progress])).not.toMatch(/private line|later/);
      expect(f.errors).toStrictEqual([]);
    });

  it("a burst drops the newest messages and marks the gap without waiting", async () => {
    const f = await observeText(
      Array.from({ length: 12 }, (_, i) => [String(i)]),
      9,
    );
    const running = f.run();
    await f.ready;
    f.finish();
    if ((await running).variant !== "completed") expect.unreachable();
    const { omitted, messages } = f.snapshot();
    if (!omitted) expect.unreachable();
    expect(messages.map((m) => m.text)).toStrictEqual(["0", "1", "2", "3", "4", "5", "6", "7"]);
  });

  it("only the newest valid progress line of a live message changes now, even when estimates fall", async () => {
    const f = observeReports([
      ["Progress: coding | 80% | 5 min"],
      ["Checking again.\nProgress: reading | 70% | 10 min\nProgress: writing tests | 60% | 15 min\nMore text."],
      [
        [
          "Progress: broken | 101% | 1 min",
          "Progress: broken | 1% | 1441 min",
          "Progress: broken | 1% | 3 min extra",
          "Progress: a\u001bb | 1% | 3 min",
          `Progress: ${"a".repeat(61)} | 1% | 2 min`,
        ].join("\n"),
      ],
    ]);
    const running = f.run();
    await Promise.race([f.ready, running]);
    f.finish();
    expect((await running).variant).toBe("completed");
    const report = f.buffer.report(execution);
    if (!report) expect.unreachable();
    const work = {
      projectId: scope.projectId,
      itemId: "item",
      status: "running",
      stage: { stageId: "implement", traversalSeq: 1, state: "running" },
      tasks: {
        variant: "known",
        omitted: 0,
        items: [
          {
            assignmentId: execution.logicalTurn.assignmentId,
            state: "running",
            run: { runId: fence.runId, phase: "in_turn" },
          },
        ],
      },
      openSteers: { variant: "unknown" },
      spend: { variant: "unknown" },
    };
    if (!validateWorkStatus(work)) expect.unreachable();
    const facts = { work, progress: {}, reason: {}, openApprovals: 0, reports: [report] };
    const at = Date.parse(report.at);
    const fresh = statusSentence(facts, at + 120_000);
    expect(fresh.now).toBe(
      "An agent is writing the change. The agent was last active 2 min ago and reported writing tests, 60 % of this turn done, about 15 more minutes (said 2 min ago).",
    );
    expect(fresh.next).toBe(statusSentence({ ...facts, reports: [] }, at).next);
    expect(statusSentence(facts, at + 720_000).now).toContain("(said 12 min ago).");
    f.buffer.end(execution);
    expect(f.buffer.report(execution)).toBeUndefined();
  });

  it("a progress line containing a protected value never reaches the live report", async () => {
    const f = observeReports([["Progress: previous-bearer | 20% | 10 min"]]);
    const running = f.run();
    await Promise.race([f.ready, running]);
    f.finish();
    await expect(running).rejects.toMatchObject({ type: "turn_lost" });
    expect(f.buffer.read(scope.projectId, fence.runId, execution).state).toBe("withheld");
    expect(f.buffer.report(execution)).toBeUndefined();
  });
});
