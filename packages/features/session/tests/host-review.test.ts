import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { callTool, execution, fixtureHost, hash, secondEmail } from "./host-fixture.ts";

const head = "1".repeat(40);
const review = {
  baseRevision: "2".repeat(40),
  diffDigest: hash("diff"),
  journalId: `journal-${"3".repeat(64)}`,
};
const approve = {
  schemaVersion: 1,
  headRevision: head,
  diffDigest: review.diffDigest,
  answer: "approve",
  summary: "It refuses an empty name.",
  reasons: [],
  lookedAt: ["name.js: the new check"],
};

/** A run that reviews a finished change. The agent looks at it once and then says `last`. */
function reviewing(t: TestContext, ...last: string[]) {
  const f = fixtureHost(t);
  f.launch.workspace = { repository: "repo", baseRevision: head };
  f.launch.review = review;
  f.state.head = head;
  f.state.turn = async function* () {
    yield { type: "session.started", nativeSessionId: "native", cliVersion: f.pins.cliVersion };
    yield { type: "assistant.text", text: "I look at the change first." };
    yield { type: "tool.requested", tool: "mcp__sandbox__run", callId: "call" };
    yield { type: "tool.completed", tool: "mcp__sandbox__run", callId: "call", status: "ok" };
    for (const text of last) yield { type: "assistant.text", text };
    yield { type: "turn.completed", stopReason: "end" };
  };
  return f;
}

// Why: the reviewer must see exactly the commit that would be shipped, and be able to change or reach nothing.
test("a review reads the sealed copy, without a network, a tool of the factory or a way to write", async (t) => {
  const text = JSON.stringify(approve);
  const f = reviewing(t, text.slice(0, 20), text.slice(20));
  const turn = f.state.turn;
  assert.ok(turn);
  let diff = "";
  f.state.turn = async function* (input) {
    for await (const event of turn(input)) {
      yield event;
      if (event.type === "tool.requested") diff = await callTool(f, `git diff ${review.baseRevision} ${head}`);
    }
  };
  f.options.repository = async () => assert.fail("a review doesn't use the repository");
  const sources: unknown[] = [];
  const { prepare } = f.options.workspace;
  f.options.workspace.prepare = (request) => {
    sources.push(request.repository);
    return prepare(request);
  };
  const a = await f.open();
  await a.ready();
  const result = await a.run(execution);
  assert.equal(JSON.parse(diff).result.isError, false, diff);
  assert.equal(result.variant, "completed");
  assert.equal(result.wipCommit, undefined);
  assert.deepEqual(sources, [{ path: join(f.root, `${review.journalId}.git`), baseRevision: head }]);
  assert.deepEqual([f.sandboxes[0]?.workspace, f.sandboxes[0]?.env], ["read_only_clone", {}]);
  const [spec] = f.specs;
  assert.ok(spec?.tools?.length);
  assert.deepEqual(spec.tools, ["mcp__sandbox__read_file", "mcp__sandbox__search", "mcp__sandbox__run"]);
  assert.ok(spec.tools.every((tool) => f.pins.expectedTools.includes(tool)));
  assert.match(spec.prompt, /every 3 minutes.*another part.*Progress: writing tests \| 60% \| 15 min.*up or down/);
  assert.doesNotMatch(spec.prompt, /[Cc]ommit your work|commit message/);
  assert.deepEqual(
    f.kept.map((kept) => JSON.parse(kept)),
    [approve],
  );
  // The seal covers the answer, and the host can still read its own journal.
  assert.deepEqual(await a.run(execution), result);
  assert.equal(f.specs.length, 1);
  // Another answer under the same seal would put words into the reviewer's mouth.
  const found = await a.read();
  assert.ok(found.variant === "found");
  const file = join(f.root, `${found.journalId}.json`);
  const journal = readFileSync(file, "utf8");
  const answerDigest = hash(f.kept[0] ?? "");
  assert.ok(journal.includes(answerDigest));
  writeFileSync(file, journal.replace(answerDigest, hash("other")));
  await assert.rejects(a.read(), { type: "journal_invalid" });
});

// A joined commit never entered the writer's mirror. The review still runs without a network.
test("a review of a join reads its checked copy and seals the answer", async (t) => {
  const f = reviewing(t, JSON.stringify(approve));
  f.launch.review = { ...review, joinedMirror: "item.copy" };
  const { prepare } = f.options.workspace;
  f.options.workspace.prepare = (request) => {
    assert.deepEqual(request.repository, { path: join(f.root, "..", "joined", "item.copy"), baseRevision: head });
    return prepare(request);
  };
  const a = await f.open();
  await a.ready();
  assert.equal((await a.run(execution)).variant, "completed");
  assert.deepEqual(
    f.kept.map((text) => JSON.parse(text)),
    [approve],
  );
});

// Why: the count of the keys must not take a quotation mark, a colon or a brace inside a text for a key.
test("an answer whose texts look like JSON is still an answer", async (t) => {
  const said = { ...approve, summary: '"answer": "ask_owner", {"a": 1}', lookedAt: ['x\\": "y', "a\\", ":"] };
  const f = reviewing(t, JSON.stringify(said, null, 2));
  const a = await f.open();
  await a.ready();
  assert.equal((await a.run(execution)).variant, "completed");
  assert.deepEqual(
    f.kept.map((kept) => JSON.parse(kept)),
    [said],
  );
});

// Why: nobody may guess what a reviewer meant, and a review without an answer must not lose the finished change.
for (const [name, last] of [
  ["prose around it", `Here is my answer: ${JSON.stringify(approve)}`],
  ["a code fence", `\`\`\`json\n${JSON.stringify(approve)}\n\`\`\``],
  ["a word", "APPROVED"],
  ["nothing", ""],
  ["another commit", JSON.stringify({ ...approve, headRevision: "4".repeat(40) })],
  ["another diff", JSON.stringify({ ...approve, diffDigest: hash("other") })],
  ["an approval with a reason", JSON.stringify({ ...approve, reasons: [{ code: "unsure", text: "Hm.", paths: [] }] })],
  // The parser keeps the last of two keys, so each of these would pass as an approval or lose what was said first.
  ["an objection before the approval", JSON.stringify(approve).replace("{", '{"answer":"ask_owner",')],
  ["a repeated key in another spelling", JSON.stringify(approve).replace("{", '{"\\u0061nswer" : "ask_owner",')],
  ["the same key and value twice", JSON.stringify(approve).replace("{", '{"schemaVersion":1,')],
  [
    "a repeated key inside a reason",
    JSON.stringify({ ...approve, answer: "ask_owner", reasons: [{ code: "unsure", text: "Hm.", paths: [] }] }).replace(
      '"code"',
      '"code":"risky_behaviour","code"',
    ),
  ],
  ["a NUL", JSON.stringify({ ...approve, summary: "a\u0000b" })],
  ["too much", JSON.stringify(approve) + " ".repeat(65_536)],
] as const)
  test(`a last message with ${name} is no answer, and the run still completes`, async (t) => {
    const f = reviewing(t, last);
    const a = await f.open();
    await a.ready();
    assert.equal((await a.run(execution)).variant, "completed");
    assert.deepEqual(f.kept, []);
    assert.ok(f.errors.includes("review_unanswered"));
    assert.deepEqual((await a.read()).variant, "found");
  });

// Why: JSON can write a value so that the scan of the raw text misses it. The owner would then be shown the value.
test("an answer with a protected value written in another way is withheld", async (t) => {
  const f = reviewing(t, JSON.stringify({ ...approve, summary: secondEmail }).replace("@", "\\u0040"));
  const a = await f.open();
  await a.ready();
  await assert.rejects(a.run(execution), { type: "turn_lost" });
  assert.deepEqual(f.kept, []);
});

// Why: a commit that appears in a review was made by nobody who may write.
test("a review whose commit changed fails", async (t) => {
  const f = reviewing(t, JSON.stringify(approve));
  const a = await f.open();
  await a.ready();
  f.state.head = "5".repeat(40);
  await assert.rejects(a.run(execution), { type: "turn_lost" });
  assert.deepEqual(f.kept, []);
  // The cleanup container has to keep the mount policy of the run.
  assert.deepEqual(
    f.sandboxes.map((spec) => spec.workspace),
    ["read_only_clone", "none"],
  );
  assert.ok(!f.steps.includes("stage"));
});
