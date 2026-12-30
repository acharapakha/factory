import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { askTools, callTool, closeHostFixtures, execution, fixtureHost, hash, secondEmail } from "./host-fixture.ts";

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
function reviewing(...last: string[]) {
  const f = fixtureHost();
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

describe("host review", () => {
  afterEach(closeHostFixtures);
  // Why: the reviewer must see exactly the commit that would be shipped, and be able to change or reach nothing.
  it("a review reads the sealed copy, without a network, a tool of the factory or a way to write", async () => {
    const text = JSON.stringify(approve);
    const f = reviewing(text.slice(0, 20), text.slice(20));
    const turn = f.state.turn;
    if (!turn) expect.unreachable();
    let diff = "";
    f.state.turn = async function* (input) {
      for await (const event of turn(input)) {
        yield event;
        if (event.type === "tool.requested") diff = await callTool(f, `git diff ${review.baseRevision} ${head}`);
      }
    };
    f.options.repository = async () => expect.unreachable("a review doesn't use the repository");
    const sources: unknown[] = [];
    const { prepare } = f.options.workspace;
    f.options.workspace.prepare = (request) => {
      sources.push(request.repository);
      return prepare(request);
    };
    const a = await f.open();
    await a.ready();
    const result = await a.run(execution);
    expect(JSON.parse(diff).result.isError, diff).toBe(false);
    if (result.variant !== "completed") expect.unreachable();
    if (result.wipCommit !== undefined) expect.unreachable();
    expect(sources).toStrictEqual([{ path: join(f.root, `${review.journalId}.git`), baseRevision: head }]);
    expect([f.sandboxes[0]?.workspace, f.sandboxes[0]?.env]).toStrictEqual(["read_only_clone", {}]);
    const [spec] = f.specs;
    if (!spec?.tools?.length) expect.unreachable();
    expect(spec.tools).toStrictEqual(["mcp__sandbox__read_file", "mcp__sandbox__search", "mcp__sandbox__run"]);
    if (!spec.tools.every((tool) => f.pins.expectedTools.includes(tool))) expect.unreachable();
    expect(spec.prompt).toMatch(/every 3 minutes.*another part.*Progress: writing tests \| 60% \| 15 min.*up or down/);
    expect(spec.prompt).not.toMatch(/[Cc]ommit your work|commit message/);
    expect(f.kept.map((kept) => JSON.parse(kept))).toStrictEqual([approve]);
    // The seal covers the answer, and the host can still read its own journal.
    expect(await a.run(execution)).toStrictEqual(result);
    if (f.specs.length !== 1) expect.unreachable();
    // Another answer under the same seal would put words into the reviewer's mouth.
    const found = await a.read();
    if (!(found.variant === "found")) expect.unreachable();
    const file = join(f.root, `${found.journalId}.json`);
    const journal = readFileSync(file, "utf8");
    const answerDigest = hash(f.kept[0] ?? "");
    if (!journal.includes(answerDigest)) expect.unreachable();
    writeFileSync(file, journal.replace(answerDigest, hash("other")));
    await expect(a.read()).rejects.toMatchObject({ type: "journal_invalid" });
  });

  for (const complete of [true, false])
    it(`retries a premature approval once and ${complete ? "keeps the new answer" : "rejects a skipped page"}`, async () => {
      const objection = { ...approve, answer: "ask_owner", reasons: [{ code: "unsure", text: "Why?", paths: [] }] };
      const f = reviewing(JSON.stringify(approve));
      const { exec } = f.options.containers;
      f.options.containers.exec = async (id, scope, command) => {
        const result = await exec(id, scope, command);
        if (!result.ok || !command.argv.includes("diff")) return result;
        const stdout = (async function* () {
          yield Buffer.from(".".repeat(80_001));
        })();
        return { ok: true, value: { ...result.value, stdout } };
      };
      const pins = `${review.baseRevision} ${head}`;
      const stat = `git diff --stat ${pins}`;
      const file = `git diff ${pins} -- name.js`;
      const page = (command: string, start_byte: number) =>
        askTools(f, "tools/call", { name: "run", arguments: { command, start_byte } });
      const turn = f.state.turn;
      if (!turn) expect.unreachable();
      f.state.turn = async function* (input) {
        const retry = f.inputs.length === 2;
        for await (const event of turn(input)) {
          if (event.type === "tool.requested") {
            if (retry) {
              await page(stat, 40_000);
              await page(stat, 80_000);
              if (complete) await page(file, 40_000);
              await page(file, 80_000);
            } else {
              await page(file, 0);
              await page(stat, 0);
            }
          }
          yield retry && event.type === "assistant.text" ? { ...event, text: JSON.stringify(objection) } : event;
        }
      };
      const a = await f.open();
      await a.ready();
      expect((await a.run(execution)).variant).toBe("completed");
      expect(f.inputs).toHaveLength(2);
      expect(f.inputs[1]?.objective.text).toContain("start_byte");
      expect(f.kept.map((text) => JSON.parse(text))).toStrictEqual(complete ? [objection] : []);
      expect(f.errors.includes("review_unanswered")).toBe(!complete);
    });

  it("reviews a plan at its original revision and seals an answer bound to the report", async () => {
    const diffDigest = hash("plan report");
    const answer = { ...approve, diffDigest };
    const f = reviewing(JSON.stringify(answer));
    f.launch.review = { baseRevision: head, diffDigest, journalId: review.journalId };
    const path = join(f.root, "original");
    f.options.repository = async () => ({ path, hosts: ["example.com"] });
    const { prepare } = f.options.workspace;
    f.options.workspace.prepare = (request) => {
      expect(request.repository).toStrictEqual({ path, baseRevision: head });
      return prepare(request);
    };
    const opened = await f.open();
    await opened.ready();
    expect((await opened.run(execution)).variant).toBe("completed");
    expect([f.sandboxes[0]?.workspace, f.sandboxes[0]?.env]).toStrictEqual(["read_only_clone", {}]);
    expect(f.kept.map((bytes) => JSON.parse(bytes))).toStrictEqual([answer]);
  });

  // A joined commit never entered the writer's mirror. The review still runs without a network.
  it("a review of a join reads its checked copy and seals the answer", async () => {
    const f = reviewing(JSON.stringify(approve));
    f.launch.review = { ...review, joinedMirror: "item.copy" };
    const { prepare } = f.options.workspace;
    f.options.workspace.prepare = (request) => {
      expect(request.repository).toStrictEqual({ path: join(f.root, "..", "joined", "item.copy"), baseRevision: head });
      return prepare(request);
    };
    const a = await f.open();
    await a.ready();
    if ((await a.run(execution)).variant !== "completed") expect.unreachable();
    expect(f.kept.map((text) => JSON.parse(text))).toStrictEqual([approve]);
  });

  // Why: the count of the keys must not take a quotation mark, a colon or a brace inside a text for a key.
  it("an answer whose texts look like JSON is still an answer", async () => {
    const said = { ...approve, summary: '"answer": "ask_owner", {"a": 1}', lookedAt: ['x\\": "y', "a\\", ":"] };
    const f = reviewing(JSON.stringify(said, null, 2));
    const a = await f.open();
    await a.ready();
    if ((await a.run(execution)).variant !== "completed") expect.unreachable();
    expect(f.kept.map((kept) => JSON.parse(kept))).toStrictEqual([said]);
  });

  // Why: nobody may guess what a reviewer meant, and a review without an answer must not lose the finished change.
  for (const [name, last] of [
    ["prose around it", `Here is my answer: ${JSON.stringify(approve)}`],
    ["a code fence", `\`\`\`json\n${JSON.stringify(approve)}\n\`\`\``],
    ["a word", "APPROVED"],
    ["nothing", ""],
    ["another commit", JSON.stringify({ ...approve, headRevision: "4".repeat(40) })],
    ["another diff", JSON.stringify({ ...approve, diffDigest: hash("other") })],
    [
      "an approval with a reason",
      JSON.stringify({ ...approve, reasons: [{ code: "unsure", text: "Hm.", paths: [] }] }),
    ],
    // The parser keeps the last of two keys, so each of these would pass as an approval or lose what was said first.
    ["an objection before the approval", JSON.stringify(approve).replace("{", '{"answer":"ask_owner",')],
    ["a repeated key in another spelling", JSON.stringify(approve).replace("{", '{"\\u0061nswer" : "ask_owner",')],
    ["the same key and value twice", JSON.stringify(approve).replace("{", '{"schemaVersion":1,')],
    [
      "a repeated key inside a reason",
      JSON.stringify({
        ...approve,
        answer: "ask_owner",
        reasons: [{ code: "unsure", text: "Hm.", paths: [] }],
      }).replace('"code"', '"code":"risky_behaviour","code"'),
    ],
    ["a NUL", JSON.stringify({ ...approve, summary: "a\u0000b" })],
    ["too much", JSON.stringify(approve) + " ".repeat(65_536)],
  ] as const)
    it(`a last message with ${name} is no answer, and the run still completes`, async () => {
      const f = reviewing(last);
      const a = await f.open();
      await a.ready();
      if ((await a.run(execution)).variant !== "completed") expect.unreachable();
      expect(f.kept).toStrictEqual([]);
      if (!f.errors.includes("review_unanswered")) expect.unreachable();
      expect((await a.read()).variant).toStrictEqual("found");
    });

  // Why: JSON can write a value so that the scan of the raw text misses it. The owner would then be shown the value.
  it("an answer with a protected value written in another way is withheld", async () => {
    const f = reviewing(JSON.stringify({ ...approve, summary: secondEmail }).replace("@", "\\u0040"));
    const a = await f.open();
    await a.ready();
    await expect(a.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
    expect(f.kept).toStrictEqual([]);
  });

  // Why: a commit that appears in a review was made by nobody who may write.
  it("a review whose commit changed fails", async () => {
    const f = reviewing(JSON.stringify(approve));
    const a = await f.open();
    await a.ready();
    f.state.head = "5".repeat(40);
    await expect(a.run(execution)).rejects.toMatchObject({ type: "turn_lost" });
    expect(f.kept).toStrictEqual([]);
    // The cleanup container has to keep the mount policy of the run.
    expect(f.sandboxes.map((spec) => spec.workspace)).toStrictEqual(["read_only_clone", "none"]);
    if (f.steps.includes("stage")) expect.unreachable();
  });
});
