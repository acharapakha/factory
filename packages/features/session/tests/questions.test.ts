import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { type TestContext, test } from "node:test";
import { validateLogicalTurn, validateProjectId, validateWorkStatus } from "@acharapakha/factory-contracts";
import { statusSentence } from "@acharapakha/factory-contracts/words";
import { StorageRefusal } from "@acharapakha/factory-platform-db";
import { aFence } from "@acharapakha/factory-testkit";
import { liveAnswers, Refusal } from "../src/activities/host/index.ts";
import { type HostQuestions, outputBuffer, serveHostQuestions } from "../src/api/index.ts";
import { email, execution, fixtureHost, hash, scope } from "./host-fixture.ts";
import { streamText } from "./live-output.ts";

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

async function open(t: TestContext, change: Partial<HostQuestions> = {}, answerMs = 5_000) {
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
      used: noting("used", host.used),
    },
    key,
    0,
    { headers: 5_000, request: 5_000, answer: answerMs },
  );
  t.after(() => server.close());
  return { ...server, asked, live: liveAnswers({ url: server.url, key }) };
}
const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(4_000),
  });

// Why: the host's checks of the live run are only as good as the answers that reach it.
test("the host gets the answers of the store", async (t) => {
  const { live } = await open(t);
  assert.equal(await live.binding(bind), "bound");
  assert.deepEqual(await live.original(journal), origin);
  assert.deepEqual(await live.policy(execution), policy);
  assert.deepEqual(await live.turn({ ...execution, batchId: "other" }), execution);
  assert.deepEqual(await live.staged(execution), [identity]);
  const runIds = [fence.runId, aFence({ runId: "other" }).runId];
  assert.deepEqual(await live.ended({ projectId: scope.projectId, runIds }), [fence.runId]);
  assert.equal(await live.open({ projectId: scope.projectId }), true);
});

test("the host sends what a turn used as numbers alone", async (t) => {
  const got: unknown[] = [];
  const { live } = await open(t, {
    used: async (question) => {
      got.push(question);
      return true;
    },
  });
  assert.equal(await live.used(used), true);
  const split = { ...used, cacheWriteTokens: used.newInputTokens };
  assert.equal(await live.used(split), true);
  assert.deepEqual(got, [used, split]);
});

test("in-flight usage gets the same timeout as other live answers and retries on the same host", {
  timeout: 1_500,
}, async (t) => {
  const pending = Promise.withResolvers<true>();
  t.after(() => pending.resolve(true));
  const { url, asked } = await open(t, { used: () => pending.promise });
  const f = fixtureHost(t);
  f.options.used = liveAnswers({ url, key, timeoutMs: 200 }).used;
  f.state.turn = async function* () {
    yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
    yield { type: "usage", inputTokens: 10, cachedTokens: 7, outputTokens: 2, quality: "exact" };
    yield { type: "turn.completed", stopReason: "end" };
  };
  const host = await f.open();
  await host.ready();
  assert.equal((await host.run(execution)).variant, "completed");
  assert.deepEqual(f.errors, ["usage_store_failed"]);
  assert.deepEqual(asked, ["used"]);
  pending.resolve(true);
  await host.retryUsage();
  assert.deepEqual(asked, ["used", "used"]);
});

test("usage rejects counts past the storage limit and distinguishes permanent refusals from outages", async (t) => {
  const { live, asked } = await open(t, {
    used: async ({ turn }) => {
      if (turn === 2) throw new StorageRefusal("attempt_superseded");
      if (turn === 3) throw new StorageRefusal("invalid_request");
      if (turn === 4) throw new Error("unavailable");
      return true;
    },
  });
  assert.equal(await live.used({ ...used, outputTokens: 1e10 }), true);
  for (const cacheWriteTokens of [-1, 0.5, used.newInputTokens + 1])
    await assert.rejects(live.used({ ...used, cacheWriteTokens }), Refusal);
  await assert.rejects(live.used({ ...used, outputTokens: 1e10 + 1 }), Refusal);
  assert.deepEqual(asked, ["used"]);
  for (const turn of [2, 3]) await assert.rejects(live.used({ ...used, turn }), Refusal);
  await assert.rejects(
    live.used({ ...used, turn: 4 }),
    (error) => error instanceof Error && !(error instanceof Refusal) && error.message === "no_live_answer",
  );
});

// Why: every program of this machine can reach the port, also one that an agent started.
test("nothing is asked for a caller without the key, from a web page or with another host name", async (t) => {
  const { url, asked } = await open(t);
  const path = `${url}/host/v1/binding`;
  assert.equal((await fetch(path, { method: "POST", body: JSON.stringify(bind) })).status, 401);
  assert.equal((await post(path, bind, { authorization: `Bearer ${key.slice(1)}A` })).status, 401);
  assert.equal((await post(path, bind, { origin: "http://127.0.0.1" })).status, 403);
  const other = await new Promise<number | undefined>((resolve, reject) => {
    const headers = { host: "example.invalid", authorization: `Bearer ${key}` };
    request(path, { method: "POST", headers }, (reply) => resolve(reply.resume().statusCode))
      .on("error", reject)
      .end(JSON.stringify(bind));
  });
  assert.equal(other, 403);
  // `fetch` can't send two. Node keeps the first of them, so the second would go unseen.
  const { host, port } = new URL(url);
  const socket = connect(Number(port), "127.0.0.1");
  const body = JSON.stringify(bind);
  socket.end(
    `POST /host/v1/binding HTTP/1.1\r\nHost: ${host}\r\nHost: example.invalid\r\nAuthorization: Bearer ${key}\r\nConnection: close\r\nContent-Length: ${body.length}\r\n\r\n${body}`,
  );
  let twice = "";
  for await (const chunk of socket) twice += String(chunk);
  assert.match(twice, /^HTTP\/1\.1 403 /);
  assert.deepEqual(asked, []);
});

// A valid report cannot succeed on a listener that has nowhere to keep it.
test("a store without checked refuses even an empty report", async (t) => {
  const { url } = await open(t);
  assert.equal(
    (await post(`${url}/host/v1/checked`, { projectId: scope.projectId, runnerStart: 1, sequence: 1, passed: [] }))
      .status,
    400,
  );
});

// Malformed questions must end before the store.
test("unknown paths, other methods, malformed and oversized questions are refused", async (t) => {
  const { url, asked } = await open(t, { checked: async () => true });
  const checks = { projectId: scope.projectId, runnerStart: 1, sequence: 1, passed: [hash("check")] };
  for (const wrong of [
    { ...checks, extra: 1 },
    { ...checks, passed: ["invalid"] },
    { ...checks, runnerStart: 0 },
    { ...checks, sequence: 1.5 },
    { projectId: scope.projectId, passed: [] },
    { ...checks, passed: "bad" },
  ])
    assert.equal((await post(`${url}/host/v1/checked`, wrong)).status, 400);
  assert.equal((await post(`${url}/host/v1/tokens`, execution)).status, 400);
  assert.equal((await post(`${url}/`, bind)).status, 404);
  const get = await fetch(`${url}/host/v1/binding`, { headers: { authorization: `Bearer ${key}` } });
  assert.equal(get.status, 404);
  assert.equal((await post(`${url}/host/v1/binding`, "{")).status, 400);
  assert.equal((await post(`${url}/host/v1/binding`, { ...bind, extra: 1 })).status, 400);
  const runs = { projectId: scope.projectId, runIds: [fence.runId] };
  for (const wrong of [
    { ...runs, extra: 1 },
    { ...runs, runIds: [""] },
    { ...runs, runIds: Array(101).fill("r") },
  ])
    assert.equal((await post(`${url}/host/v1/ended`, wrong)).status, 400);
  assert.equal((await post(`${url}/host/v1/open`, runs)).status, 400);
  // Only numbers and the run's ID may leave the runner this way.
  for (const wrong of [{ ...used, text: "said" }, { ...used, outputTokens: "20" }, { ...used, turn: -1 }, runs])
    assert.equal((await post(`${url}/host/v1/used`, wrong)).status, 400);
  const large = await post(`${url}/host/v1/binding`, "x".repeat(300_000)).then(
    ({ status }) => status,
    () => 413, // The server may close the connection while the body is still on its way.
  );
  assert.equal(large, 413);
  assert.deepEqual(asked, []);
});

// Why: a lost attempt must hear that it lost, and a failure of the store must not look like an answer or leak its text.
test("a superseded attempt is told so, and any other failure is no answer", async (t) => {
  const { live, url } = await open(t, {
    policy: async () => {
      throw new StorageRefusal("attempt_superseded");
    },
    original: async () => {
      throw new Error("secret row");
    },
  });
  await assert.rejects(live.policy(execution), { message: "attempt_superseded" });
  await assert.rejects(live.original(journal), { message: "no_live_answer" });
  const reply = await post(`${url}/host/v1/original`, journal);
  assert.deepEqual([reply.status, await reply.text()], [503, ""]);
});

// Why: the host takes "never given a batch" as leave to run the turn. A refusal or a lost answer that looked the same
// would run a finished turn again.
test("only an explicit answer says that a turn was never given a batch", async (t) => {
  const none = await open(t, { original: async () => undefined });
  assert.equal(await none.live.original(journal), undefined);
  const refused = await open(t, {
    original: async () => {
      throw new StorageRefusal("attempt_superseded");
    },
  });
  await assert.rejects(refused.live.original(journal), { message: "attempt_superseded" });
  const server = createServer((_request, reply) => reply.end("{}")).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const { original } = liveAnswers({ url: `http://127.0.0.1:${address.port}`, key });
  await assert.rejects(original(journal), { message: "no_live_answer" });
});

// Why: a rule that was cut or changed on its way would let a push touch a protected file.
test("an answer that is too long or no UTF-8 is no answer", async (t) => {
  const long = await open(t, { policy: async () => ({ ...policy, protectedPaths: ["x".repeat(300_000)] }) });
  assert.equal((await post(`${long.url}/host/v1/policy`, execution)).status, 503);
  const text = Buffer.from(JSON.stringify({ answer: { ...policy, protectedPaths: ["privat?/**"] } }));
  text[text.indexOf("?")] = 0xff;
  const large = Buffer.from(JSON.stringify({ answer: { ...policy, branch: "x".repeat(300_000) } }));
  for (const body of [text, large]) {
    const server = createServer((_request, reply) => reply.end(body)).listen(0, "127.0.0.1");
    t.after(() => server.close());
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const live = liveAnswers({ url: `http://127.0.0.1:${address.port}`, key });
    await assert.rejects(live.policy(execution), { message: "no_live_answer" });
  }
});

// Why: a host that went on without an answer could let a stopped agent work on.
test("the host gets an error when nobody answers, the answer is late or it is not one", async (t) => {
  const gone = await open(t);
  await gone.close();
  await assert.rejects(gone.live.binding(bind), { message: "no_live_answer" });
  const slow = await open(t, { binding: () => new Promise(() => {}) }, 20);
  // The address itself has to give up. The host would wait longer.
  assert.equal((await post(`${slow.url}/host/v1/binding`, bind)).status, 503);
  await assert.rejects(slow.live.binding(bind), { message: "no_live_answer" });
  const empty = await open(t, { policy: async () => ({ ...policy, protectedPaths: [] }) });
  await assert.rejects(empty.live.policy(execution), { message: "no_live_answer" });
  for (const url of ["http://example.invalid:80", "http://127.0.0.1:80/x"])
    assert.throws(() => liveAnswers({ url, key }));
  for (const projectId of ["", "../other", "a/b"]) assert.throws(() => liveAnswers({ url: empty.url, key, projectId }));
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

// Why: two projects can carry the same run ID, and usage has no project field. Routing must select each project's own
// store, refuse unknown selectors and mismatched bodies before reaching any store, and disable the legacy path once
// more than one project is served.
test("multi-project listener routes same run ID separately, including usage, and refuses legacy or wrong selector", async (t) => {
  const p1 = scope.projectId;
  const p2 = "p-2";
  assert.ok(validateProjectId(p2));
  const turn2 = { projectId: p2, assignmentId: "assignment", logicalTurnSeq: 1 };
  assert.ok(validateLogicalTurn(turn2));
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

  await assert.rejects(serveHostQuestions(new Map(), key));
  await assert.rejects(serveHostQuestions(new Map([["../bad", s1.host]]), key));

  const server = await serveHostQuestions(
    new Map([
      [p1, s1.host],
      [p2, s2.host],
    ]),
    key,
  );
  t.after(() => server.close());

  const live1 = liveAnswers({ url: server.url, key, projectId: p1 });
  const live2 = liveAnswers({ url: server.url, key, projectId: p2 });

  assert.equal(await live1.binding(bind), "bound");
  assert.equal(await live2.binding(bind2), "unbound");
  assert.deepEqual(await live1.policy(execution), policy);
  assert.deepEqual(await live2.policy(execution2), policy2);
  assert.deepEqual(await live1.turn(execution), execution);
  assert.deepEqual(await live2.turn(execution2), execution2);
  assert.equal(await live1.open({ projectId: p1 }), true);
  assert.equal(await live2.open({ projectId: p2 }), false);
  assert.equal(await live1.checked({ projectId: p1, runnerStart: 1, sequence: 1, passed: [hash("check")] }), true);
  assert.equal(s1.asked.at(-1), "checked");
  // Same runId in both projects routes usage to each project's own store.
  const u1 = { ...used, outputTokens: 20 };
  const u2 = { ...used, outputTokens: 75 };
  assert.equal(await live1.used(u1), true);
  assert.equal(await live2.used(u2), true);
  assert.deepEqual(used1, [u1]);
  assert.deepEqual(used2, [u2]);

  // Refusals below must never reach either store.
  s1.asked.length = 0;
  s2.asked.length = 0;

  // Legacy unprefixed route is closed once more than one project is configured.
  const legacy = liveAnswers({ url: server.url, key });
  await assert.rejects(legacy.binding(bind), { message: "no_live_answer" });
  await assert.rejects(legacy.used(u1), { message: "no_live_answer" });
  assert.equal((await post(`${server.url}/host/v1/binding`, bind)).status, 404);
  assert.equal((await post(`${server.url}/host/v1/used`, u1)).status, 404);

  // Unknown or malformed selector is refused.
  const unknown = liveAnswers({ url: server.url, key, projectId: "p-unknown" });
  await assert.rejects(unknown.binding(bind), { message: "no_live_answer" });
  for (const path of [
    `/host/v1/projects/p-unknown/binding`,
    `/host/v1/projects/${p1}/binding/extra`,
    `/host/v1/projects/${p1}/`,
    `/host/v1/other/${p1}/binding`,
  ])
    assert.equal((await post(`${server.url}${path}`, bind)).status, 404, path);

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
    assert.equal((await post(`${server.url}/host/v1/projects/${p1}/${question}`, body)).status, 400, question);
  await assert.rejects(live1.binding(bind2), { message: "no_live_answer" });
  assert.deepEqual([s1.asked, s2.asked], [[], []]);
});

// Why: single-project deployments keep the unprefixed route working until every caller binds a selector, while still
// serving the prefixed path and refusing other projects.
test("single-project map keeps both the project-selected and legacy routes", async (t) => {
  const p1 = scope.projectId;
  const p2 = "p-2";
  assert.ok(validateProjectId(p2));
  const usedCalls: unknown[] = [];
  const s1 = stubHost({
    used: async (u) => {
      usedCalls.push(u);
      return true;
    },
  });
  const server = await serveHostQuestions(new Map([[p1, s1.host]]), key);
  t.after(() => server.close());

  const selected = liveAnswers({ url: server.url, key, projectId: p1 });
  const legacy = liveAnswers({ url: server.url, key });
  assert.equal(await selected.binding(bind), "bound");
  assert.equal(await legacy.binding(bind), "bound");
  assert.equal(await selected.used(used), true);
  assert.equal(await legacy.used(used), true);
  assert.equal(usedCalls.length, 2);

  s1.asked.length = 0;
  assert.equal((await post(`${server.url}/host/v1/projects/${p2}/binding`, { ...bind, projectId: p2 })).status, 404);
  assert.equal((await post(`${server.url}/host/v1/binding`, { ...bind, projectId: p2 })).status, 400);
  assert.deepEqual(s1.asked, []);

  // A plain HostQuestions listener without a project map only serves the legacy route.
  const plain = await open(t);
  assert.equal((await post(`${plain.url}/host/v1/projects/${p1}/binding`, bind)).status, 404);
  assert.deepEqual(plain.asked, []);
});

// Even a plausible lowercase word is private unless the host knows it as a tool.
test("only closed activity and timing samples reach the selected project's store", async (t) => {
  const calls: unknown[] = [];
  const accept = async (sample: unknown) => {
    calls.push(sample);
    return true as const;
  };
  const host = { ...stubHost().host, activity: accept, output: accept, timing: accept };
  const server = await serveHostQuestions(new Map([[scope.projectId, host]]), key);
  t.after(() => server.close());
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
      assert.equal((await post(path + name, { ...sample, ...extra })).status, 400);
    assert.equal((await post(path + name, sample)).status, 200);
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
    assert.equal((await post(`${path}activity`, { ...batch, ...extra })).status, 400);
  assert.equal((await post(`${path}timing`, { ...timing, toolMs: "private" })).status, 400);
  for (const extra of [{ tool: "run" }, { cut: 0 }, { sequence: 0 }, { text: "🌍".repeat(4097) }, { text: "\ud800" }])
    assert.equal((await post(`${path}output`, { ...output, message: { ...message, ...extra } })).status, 400);
  assert.equal((await post(`${path}output`, { ...output, state: "withheld" })).status, 400);
  assert.deepEqual(calls, [batch, output, timing]);
});

// Usage names no project. The short address can close while the runner is still sending the report.
test("the runner's project is selected after the upload", async (t) => {
  const { host, asked } = stubHost();
  const projects = new Map<string, HostQuestions>([[scope.projectId, host]]);
  const server = await serveHostQuestions(() => projects, key);
  t.after(() => server.close());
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
  assert.equal(status, 404);
  assert.deepEqual(asked, []);
});

// A question already being answered keeps its project, even when the short address moves to another one.
test("runner routes follow the current projects without redirecting an outstanding question", async (t) => {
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
  t.after(() => server.close());
  const question = (id: string, prefix = "") => post(`${server.url}/host/v1/${prefix}open`, { projectId: id });
  assert.equal((await question(first)).status, 404);
  projects = new Map([[first, one.host]]);
  assert.equal((await question(second)).status, 400);
  const pending = question(first);
  await entered.promise;
  projects.set(second, two.host);
  assert.equal((await question(first)).status, 404);
  assert.equal((await question(first, `projects/${second}/`)).status, 400);
  assert.equal((await question(second, `projects/${second}/`)).status, 200);
  projects.delete(first);
  assert.equal((await question(first, `projects/${first}/`)).status, 404);
  assert.equal((await question(first)).status, 400);
  assert.deepEqual(await (await question(second)).json(), { answer: false });
  finish.resolve(true);
  assert.deepEqual(await (await pending).json(), { answer: true });
  assert.deepEqual([one.asked, two.asked], [["open"], ["open", "open"]]);
});

type Output = Parameters<NonNullable<HostQuestions["output"]>>[0];

async function observeText(t: TestContext, messages: string[][], waitFor: number, provider?: string) {
  const questions: Output[] = [];
  const buffer = outputBuffer();
  const ready = Promise.withResolvers<void>();
  const f = await streamText(
    t,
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
  return { ...f, snapshot, questions, ready: ready.promise, buffer };
}

const timeout = 15_000;
test("only complete scanned messages reach the live window, clipped at a UTF-8 boundary", { timeout }, async (t) => {
  const prefix = "x".repeat(16_383);
  const full = `${prefix}🌍more`;
  const f = await observeText(t, [["I will ", "look."], [full]], 2, "fragmented-example");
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
  assert.equal((await running).variant, "completed");
  assert.equal(snapshot.state, "text");
  assert.deepEqual(
    snapshot.messages.map(({ sequence, text, cut }) => [sequence, text, cut]),
    [
      [1, "I will look.", false],
      [2, prefix, true],
    ],
  );
  // A pattern can start at the beginning of a piece, so each text is also scanned with line breaks.
  assert.deepEqual(scans, ["I will look.", "I will \nlook.", `I will look.${full}`, `I will \nlook.\n${full}`]);
  assert.doesNotMatch(JSON.stringify(f.updates), /private-call|more/);
  assert.deepEqual([...f.errors, ...f.progress], []);
});

test("whole messages from a provider with no text declaration stay separate", { timeout }, async (t) => {
  const f = await observeText(t, [["First message.", "Second message."]], 2, "whole-example");
  const providers: string[] = [];
  f.options.fragmentedText = (provider) => {
    providers.push(provider);
    return false;
  };
  const running = f.run();
  await f.ready;
  const snapshot = f.snapshot();
  f.finish();
  assert.equal((await running).variant, "completed");
  assert.deepEqual(providers, ["whole-example"]);
  assert.equal(snapshot.state, "text");
  assert.deepEqual(
    snapshot.messages.map(({ text }) => text),
    ["First message.", "Second message."],
  );
});

for (const split of [false, true])
  test(`an account address in ${split ? "two messages" : "one message"} stops release before the observer`, {
    timeout,
  }, async (t) => {
    const parts = split ? [[email.slice(0, 7)], [email.slice(7)]] : [[email]];
    const f = await observeText(t, [...parts, ["later"]], parts.length);
    const running = f.run();
    await f.ready;
    assert.deepEqual(
      f.questions.map((q) => q.state),
      split ? ["text", "withheld"] : ["withheld"],
    );
    assert.equal(f.snapshot().state, "withheld");
    f.finish();
    // Only the independent final transcript check fails the turn.
    await assert.rejects(running, { type: "turn_lost" });
    assert.doesNotMatch(JSON.stringify([f.updates, f.questions, f.errors, f.progress, f.advice]), /@example|later/);
    assert.ok(f.errors.includes("protected_value_shown"));
  });

for (const fault of ["finding", "missing", "throw", "late", "hung"])
  test(`the pattern scanner cannot expose text or block the turn (${fault})`, { timeout }, async (t) => {
    const split = fault === "finding";
    const pieces = split ? [["first"], ["private line"]] : [["private line"]];
    const f = await observeText(t, [...pieces, ["later"]], pieces.length);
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
    assert.equal((await running).variant, "completed");
    if (fault === "hung") assert.ok(signal?.aborted);
    assert.equal(before.state, split ? "withheld" : fault === "hung" ? "none" : "unavailable");
    assert.deepEqual(before.messages, []);
    assert.doesNotMatch(JSON.stringify([f.updates, f.questions, f.errors, f.progress]), /private line|later/);
    assert.deepEqual(f.errors, []);
  });

test("a burst drops the newest messages and marks the gap without waiting", { timeout }, async (t) => {
  const f = await observeText(
    t,
    Array.from({ length: 12 }, (_, i) => [String(i)]),
    9,
  );
  const running = f.run();
  await f.ready;
  f.finish();
  assert.equal((await running).variant, "completed");
  const { omitted, messages } = f.snapshot();
  assert.ok(omitted);
  assert.deepEqual(
    messages.map((m) => m.text),
    ["0", "1", "2", "3", "4", "5", "6", "7"],
  );
});

test("only the newest valid progress line of a live message changes now, even when estimates fall", {
  timeout,
}, async (t) => {
  const f = await observeText(
    t,
    [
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
    ],
    3,
  );
  const running = f.run();
  await f.ready;
  f.finish();
  assert.equal((await running).variant, "completed");
  const report = f.buffer.report(execution);
  assert.ok(report);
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
  assert.ok(validateWorkStatus(work));
  const facts = { work, progress: {}, reason: {}, openApprovals: 0, reports: [report] };
  const at = Date.parse(report.at);
  const fresh = statusSentence(facts, at + 120_000);
  assert.equal(
    fresh.now,
    "An agent is working on the change: writing tests, 60 % done, about 15 more minutes (said 2 min ago).",
  );
  assert.equal(fresh.next, statusSentence({ ...facts, reports: [] }, at).next);
  assert.equal(statusSentence(facts, at + 720_000).now, "An agent is working on the change: no report for 12 min.");
  f.buffer.end(execution);
  assert.equal(f.buffer.report(execution), undefined);
});

test("a progress line containing a protected value never reaches the live report", { timeout }, async (t) => {
  const f = await observeText(t, [["Progress: previous-bearer | 20% | 10 min"]], 1);
  const running = f.run();
  await f.ready;
  f.finish();
  await assert.rejects(running, { type: "turn_lost" });
  assert.equal(f.snapshot().state, "withheld");
  assert.equal(f.buffer.report(execution), undefined);
});
