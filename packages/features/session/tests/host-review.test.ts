import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { digest, skillDigest } from "@acharapakha/factory-contracts/digest";
import { reviewRules } from "../src/activities/index.ts";
import { callTool, closeHostFixtures, execution, fixtureHost, hash, secondEmail } from "./host-fixture.ts";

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

  it.each(["rare", "danger", "override"])("carries the current scope decision into review for %s", async (variant) => {
    const danger = variant === "danger";
    const objection = danger
      ? "Replacing a draft loses the previous version."
      : "Support a second crash during cleanup.";
    const decision = [
      "## Required",
      "Save the draft with the existing storage.",
      "## Objections to address",
      danger ? objection : "None.",
      "## Outside scope",
      danger ? "None." : `${objection} A single failure already stops with a clear error.`,
    ].join("\n");
    let stored: string | null = null;
    const scope = async ({ decision }: { decision?: string }) => {
      stored ??= decision ?? null;
      return stored;
    };
    const f = fixtureHost();
    f.launch.writer = true;
    f.launch.workspace = { repository: "repo", baseRevision: head };
    f.state.head = head;
    f.launch.roundHistory = {
      count: 4,
      ends: [{ reason: "local_fix" }, ...Array.from({ length: 3 }, () => ({ reason: "review_objection" }))],
    };
    f.launch.objections = {
      text: objection,
      labels: { untrusted: true, sensitive: false, uSources: ["review"], sSources: [] },
    };
    f.options.roundScope = scope;
    const earlier = JSON.stringify({ earlierFindings: ["A cut answer.", "An empty answer."] });
    const content = { objective: `Save drafts.\n\nEarlier reviews:\n${earlier}`, messages: [] };
    f.options.readTurn = async (input) => ({ execution: input, content });
    f.options.ask = async ({ rules, text }) => {
      if (!rules.includes("why the work keeps returning")) return '{"extra":false}';
      expect(rules).toContain("weaker protection");
      expect(rules).toContain("set one simple rule for all of them under Objections to address");
      expect(text).toContain(objection);
      expect(JSON.parse(text).objective).toContain(earlier);
      return decision;
    };
    const writer = await f.open();
    await writer.ready();
    await writer.run({ ...execution, turnContentDigest: digest(content) });
    await writer.end();
    expect(f.inputs[0]?.objective.text).toContain(decision);

    const edited = decision
      .replace("Objections to address\nNone.", `Objections to address\n${objection}`)
      .replace(`${objection} A single failure already stops with a clear error.`, "None.");
    if (variant === "override") stored = edited;
    const current = variant === "override" ? edited : decision;
    const blocked = {
      ...approve,
      answer: "ask_owner",
      reasons: [{ code: "risky_behaviour", text: objection, paths: ["draft.ts"] }],
    };
    for (const focus of ["correctness", "design"] as const) {
      const r = reviewing();
      r.launch.review = { ...review, focus };
      r.options.roundScope = scope;
      r.state.turn = async function* (input) {
        expect(input.objective.text).toContain(current);
        if (variant === "override") expect(input.objective.text).not.toContain(decision);
        expect(input.objective.text).toContain("Do not raise a scoped-out objection again");
        expect(input.objective.text).toContain("the owner's decision counts, whichever came first");
        expect(input.objective.text).toContain("weaker protection");
        yield { type: "session.started", nativeSessionId: "native", cliVersion: r.pins.cliVersion };
        yield { type: "assistant.text", text: JSON.stringify(variant === "rare" ? approve : blocked) };
        yield { type: "turn.completed", stopReason: "end" };
      };
      const reviewer = await r.open();
      await reviewer.ready();
      expect((await reviewer.run(execution)).variant).toBe("completed");
      expect(r.kept.map((text) => JSON.parse(text))).toEqual([variant === "rare" ? approve : blocked]);
      await reviewer.end();
    }
  });

  // Why: the factory's scope decision stood where the owner's rule had corrected it.
  it.each(["writer", "reviewer"])("the owner's rule goes before the scope decision for the %s", async (role) => {
    const f = role === "reviewer" ? reviewing(JSON.stringify(approve)) : fixtureHost();
    if (role === "writer") {
      f.launch.writer = true;
      f.launch.workspace = { repository: "repo", baseRevision: head };
      f.state.head = head;
    }
    const decision = "## Required\nKeep drafts.\n## Objections to address\nNone.\n## Outside scope\nNone.";
    f.options.roundScope = async () => decision;
    const rule = JSON.stringify({ decisions: ["Do not keep drafts."] });
    const content = { objective: `Save files.\n\n${rule}`, messages: [] };
    f.options.readTurn = async (input) => ({ execution: input, content });
    const agent = await f.open();
    await agent.ready();
    await agent.run({ ...execution, turnContentDigest: digest(content) });
    const text = f.inputs[0]?.objective.text ?? "";
    expect(text.indexOf(rule)).toBeGreaterThan(0);
    expect(text.indexOf(decision)).toBeGreaterThan(text.indexOf(rule));
    expect(text).toContain("the owner's decision counts, whichever came first");
    await agent.end();
  });

  // Why: each new rare case sent the change back once more, although the scope was already decided.
  it.each([
    ["a new rare case is noted", undefined, "A third crash while the error is written leaves a temporary file."],
    ["an open point isn't settled", "not_the_ticket", "Saving an empty draft still reports success."],
    ["a real danger", "risky_behaviour", "The correction drops the access check, so anyone can read a draft."],
  ])("a review after the scope decision: %s", async (_, code, finding) => {
    const decision = [
      "## Required",
      "Save the draft.",
      "## Objections to address",
      "Every save that fails reports an error.",
      "## Outside scope",
      "A second crash during cleanup.",
    ].join("\n");
    const answer = code
      ? { ...approve, answer: "ask_owner", reasons: [{ code, text: finding, paths: ["draft.ts"] }] }
      : { ...approve, summary: `It reports a failed save. ${finding}` };
    const r = reviewing(JSON.stringify(answer));
    r.launch.rules = reviewRules(
      { description: "Reviewer" },
      { workspace: { repository: "repo", baseRevision: head }, review },
    );
    r.options.roundScope = async () => decision;
    const reviewer = await r.open();
    await reviewer.ready();
    expect((await reviewer.run(execution)).variant).toBe("completed");
    const rules = r.specs[0]?.prompt ?? "";
    expect(rules).toContain("An owner's decision takes precedence, whichever came first");
    expect(rules).toMatch(/check each quoted owner's decision.*isn't followed, object with not_the_ticket/);
    expect(rules).toContain(
      "Answer two questions only. Is each point under its Required and Objections to address settled?",
    );
    // Why: what was already missing before the correction sent the change back as something it broke.
    const unseen = "no diff of the last correction is available";
    expect(rules).toContain(unseen);
    const correction = { ...review, fullBaseRevision: "4".repeat(40) };
    const workspace = { repository: "repo", baseRevision: head };
    expect(reviewRules({ description: "Reviewer" }, { workspace, review: correction })).not.toContain(unseen);
    const { diffDigest } = review;
    const planOfReview = {
      kind: "rewrite" as const,
      headRevision: head,
      diffDigest,
      previous: "previous",
      priorDigest: diffDigest,
    };
    const rewrite = reviewRules({ description: "Reviewer" }, { workspace, review: correction, planOfReview });
    expect(rewrite).toContain(`Review the whole change from ${correction.fullBaseRevision}.`);
    expect(rewrite).toContain(`use git diff ${review.baseRevision} ${head} to see what the last correction broke`);
    expect(rewrite).toContain("isn't broken by the correction");
    expect(rewrite).not.toContain(unseen);
    expect(rewrite).not.toContain("They don't widen the rest of the review");
    expect(rules).toMatch(/put anything else you find in the summary.*new rare case.*Only a real danger still blocks/);
    const note = r.inputs[0]?.objective.text ?? "";
    expect(note).toContain(decision);
    expect(note).toContain("notes anything else in its summary without sending the change back");
    expect(note).not.toContain("findings that break a ticket promise");
    expect(r.kept.map((text) => JSON.parse(text))).toEqual([answer]);
    await reviewer.end();
  });

  it("does not start review when the current ticket scope is unavailable", async () => {
    const r = reviewing();
    r.options.roundScope = async () => {
      throw new Error("unavailable");
    };
    const reviewer = await r.open();
    await reviewer.ready();
    await expect(reviewer.run(execution)).rejects.toThrow("turn_lost");
    expect(r.inputs).toHaveLength(0);
    await reviewer.end();
  });

  it("a reviewer gets only the four questions from least-change in place of the folder", async () => {
    const questions = "## Four questions\nTrace the input.";
    const guidance = "## When you review a change\nName the harm.";
    const bytes = Buffer.from(`${questions}\n## Writing\nWrite first.\n${guidance}\n## Done\nFinish.`);
    const files = [{ path: "SKILL.md", bytes, executable: false }];
    for (const f of [reviewing(JSON.stringify(approve)), fixtureHost()]) {
      if (!f.launch.review) f.launch.writer = true;
      f.launch.skills = [{ skillId: "least-change", digest: skillDigest(files) }];
      f.options.skill = async () => files;
      const a = await f.open();
      await a.ready();
      await a.run(execution);
      const prompt = f.specs[0]?.prompt ?? "";
      expect(prompt.includes(questions)).toBe(!!f.launch.review);
      expect(prompt).not.toContain(guidance);
      expect(prompt.includes("/etc/factory/skills/least-change")).toBe(!f.launch.review);
      expect(prompt).not.toMatch(/Write first|Finish\./);
      await a.end();
    }
  });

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

  it("reviews a plan at its original revision and seals an answer bound to the report", async () => {
    const diffDigest = hash("plan report");
    const answer = { ...approve, diffDigest };
    const f = reviewing(JSON.stringify(answer));
    f.launch.review = { baseRevision: head, diffDigest, journalId: review.journalId };
    const path = join(f.root, "original");
    f.options.repository = async () => ({ path, hosts: "any" });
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
