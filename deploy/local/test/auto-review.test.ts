import assert from "node:assert/strict";
import { hash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { digestBytes } from "../../../packages/contracts/src/digest.ts";
import { reviewFile } from "../../../packages/features/projects/src/api/index.ts";
import { readProjectYaml } from "../../../packages/features/projects/src/project-yaml.ts";
import { reviewAccounts } from "../auto-review.ts";
import { PROJECT } from "./home.ts";
import { factory } from "./launcher.ts";

const address = "reviewer@example.invalid";
const second = "second@example.invalid";
const model = "codex-fixture";
const bindings = "project.bindings.{role}";
const read = (file: string) => readFileSync(file, "utf8");

async function fixture(t: TestContext) {
  const f = await factory(t);
  const { home, runner } = f.at;
  const file = join(home, "project.yaml");
  const account = join(runner, "account");
  const folder = join(home, "automatic-review");
  const record = join(folder, `${PROJECT}.json`);
  const original = read(file);
  const first = read(account);
  mkdirSync(join(f.env.HOME, ".codex"), { mode: 0o700 });
  const install = (signedIn = true, email: string | null = address) => {
    // The test's program is first on PATH. With none, keep the harness's explicit missing path.
    Reflect.deleteProperty(f.env, "FACTORY_CODEX_PROGRAM");
    f.put(
      "bin/codex",
      `#!/bin/sh
exec '${process.execPath}' '${f.root}/packages/connectors/runtime-codex/tests/fake-codex.ts' '${f.root}/answers' "$@"\n`,
    );
    f.putJson("answers", {
      version: "0.179.0",
      leaks: [],
      account: signedIn ? { type: "chatgpt", email } : null,
      models: {
        models: [
          {
            slug: model,
            visibility: "list",
            priority: 1,
            tool_mode: "code_mode_only",
            base_instructions: "test",
            supported_reasoning_levels: [{ effort: "medium" }],
            apply_patch_tool_type: null,
            experimental_supported_tools: [],
          },
        ],
      },
    });
  };
  const start = async (verb = "up") => {
    const up = await f.launch(verb);
    const safe = (text: string) =>
      assert.ok(!text.includes(address) && !text.includes(second) && !text.includes(first));
    safe(up.text());
    assert.ok(!up.ended(), up.text());
    safe(read(join(home, "readiness.json")));
    if (existsSync(record)) safe(read(record));
    assert.deepEqual(f.readiness().ready, [PROJECT]);
    await up.stop();
    safe(up.text());
    return up.text();
  };
  const parsed = () => {
    const result = readProjectYaml(read(file));
    assert.ok(result.ok);
    return result.value.doc.toJS();
  };
  const unchanged = () => {
    assert.equal(read(file), original);
    assert.ok(read(account) === first);
    assert.ok(!existsSync(record));
  };
  const mark = join(folder, `${PROJECT}.writer.json`);
  return { ...f, start, file, account, folder, record, mark, original, first, install, parsed, unchanged };
}

test("keep other providers and a known address, and reject a malformed replacement", () => {
  const before = "agy: another@example.invalid\ncodex: prior@example.invalid\nclaude: primary@example.invalid\n";
  assert.ok(reviewAccounts(before).next === before);
  assert.ok(reviewAccounts(before, address).next === before.replace("prior@example.invalid", address));
  assert.throws(
    () => reviewAccounts(before, `${address}\n`),
    (error) => !String(error).includes(address),
  );
});

test("even empty profiles are a choice, but an empty role chain is not", () => {
  assert.ok(reviewFile("profiles: {}").chosen);
  const empty = "settings:\n  project.bindings.{role}: {lead: {chain: []}}";
  assert.ok(!reviewFile(empty).chosen);
  const profiles = { reviewer: { provider: "codex" } };
  const roles = { validator: { chain: ["reviewer"], distinct_provider_from: "lead" } };
  const text = reviewFile(empty).edit("ticket_with_review", { profiles, bindings: roles });
  const generated = reviewFile(text);
  assert.ok(generated.matches(profiles, roles));
  assert.ok(!generated.matches(profiles, { validator: { chain: ["reviewer"] } }));
  assert.ok(!generated.matches({ ...profiles, other: {} }, roles));
});

test("setup, runner and resume agree on the new roles and a second start writes nothing", async (t) => {
  const f = await fixture(t);
  f.install();
  const text = await f.start();
  assert.match(text, /factory.*codex-fixture.*profiles: \{\}.*ticket_without_validation/);
  const project = f.parsed();
  const [id = "", writer = "", ...rest] = Object.keys(project.profiles);
  assert.match(id, /^codex-review-[a-f0-9]{8}$/);
  assert.match(writer, /^codex-write-[a-f0-9]{8}$/);
  assert.deepEqual(rest, []);
  assert.equal(project.projectId, PROJECT);
  assert.equal(project.profileId, "main");
  assert.equal(project.workType, "ticket_with_review");
  assert.deepEqual(project.settings[bindings], {
    lead: { chain: ["main", writer] },
    validator: { chain: [id, "main-review"], distinct_provider_from: "lead" },
  });
  assert.deepEqual(project.profiles[id], { provider: "codex", model, effort: "medium", modelClass: "review" });
  assert.deepEqual(project.profiles[writer], { provider: "codex", model, effort: "medium", modelClass: "coding" });
  assert.ok(read(f.file).includes("# The Linear teams"));
  assert.ok(read(f.account).trim() === `claude: ${f.first}\ncodex: ${address}`);
  assert.deepEqual(
    f.lines("first-setup").map((line) => JSON.parse(line).review),
    [true],
  );
  for (const name of [id, writer]) assert.deepEqual(f.read("first-profiles")[name], project.profiles[name]);
  assert.equal(JSON.parse(read(f.record)).state, "applied");
  assert.equal(statSync(f.folder).mode & 0o777, 0o700);
  for (const name of readdirSync(f.folder)) assert.equal(statSync(join(f.folder, name)).mode & 0o777, 0o600);
  assert.ok(readdirSync(f.folder).some((name) => read(join(f.folder, name)) === f.original));
  const snapshot = () => [
    read(f.file),
    read(f.account),
    ...readdirSync(f.folder).map((name) => read(join(f.folder, name))),
  ];
  const before = snapshot();
  await f.start();
  f.put("mounted", "");
  f.install(false);
  await f.start("resume");
  assert.ok(JSON.stringify(snapshot()) === JSON.stringify(before));
  writeFileSync(f.file, f.original);
  assert.match(await f.start(), /turned off|left off/);
  f.install();
  await f.start();
  assert.equal(read(f.file), f.original);
});

/** What a start wrote before Codex wrote changes, as fixed text: its file and its record. */
function earlierVersion(original: string) {
  const id = "codex-review-22a5f760";
  const roles = `{lead: {chain: [main]}, validator: {chain: [${id}], distinct_provider_from: lead}}`;
  const text = original
    .replace("workType: ticket_without_validation", "workType: ticket_with_review")
    .replace("settings:\n", `settings:\n  project.bindings.{role}: ${roles}\n`);
  return {
    text: `${text}\nprofiles:\n  ${id}: {provider: codex, model: codex-fixture, effort: medium, modelClass: review}\n`,
    record: {
      version: 1,
      projectId: PROJECT,
      state: "applied",
      previousWorkType: "ticket_without_validation",
      leadProfileId: "main",
      profileId: id,
      model,
      effort: "medium",
      time: "2026-01-01T00:00:00.000Z",
    },
  };
}

test("a project with only the automatic reviewer gets the writer once, after its open ticket", async (t) => {
  const f = await fixture(t);
  f.install();
  const { text: earlier, record } = earlierVersion(f.original);
  mkdirSync(f.folder, { mode: 0o700 });
  writeFileSync(f.record, JSON.stringify(record), { mode: 0o600 });
  writeFileSync(f.file, earlier);
  writeFileSync(f.account, reviewAccounts(f.first, address).next);
  const rows = [{ ...f.rows()[0], digest: hash("sha256", earlier) }];
  const unmoved = () => {
    assert.equal(read(f.file), earlier);
    assert.deepEqual(JSON.parse(read(f.record)), record);
  };
  f.putJson("rows", [{ ...rows[0], ticket: "T-1" }]);
  assert.match(await f.start(), /Codex.*ticket/);
  unmoved();
  f.putJson("rows", rows);
  f.put("tracker-down", "");
  assert.match(await f.start(), /Keeping the current file/);
  unmoved();
  f.remove("tracker-down");
  // Stopped after setup and before the new file was in place.
  f.put("crash-trial", "");
  assert.ok((await f.launch()).ended());
  await f.clean();
  assert.equal(read(f.file), earlier);
  assert.match(await f.start(), /Codex writes and reviews/);
  const both = read(f.file);
  assert.equal(f.parsed().settings[bindings].lead.chain.length, 2);
  assert.deepEqual(JSON.parse(read(f.mark)), { writer: true });
  assert.doesNotMatch(await f.start(), /Codex writes and reviews/);
  assert.equal(read(f.file), both);
});

test("an owner who takes the writer out again keeps only the reviewer", async (t) => {
  const f = await fixture(t);
  f.install();
  await f.start();
  const both = read(f.file);
  const { text } = earlierVersion(f.original);
  writeFileSync(f.file, text);
  await f.start();
  assert.equal(read(f.file), text);
  assert.deepEqual(JSON.parse(read(f.mark)), { writer: false });
  // It stays so when Codex was away in between.
  f.install(false);
  assert.match(await f.start(), /removed/);
  assert.equal(f.parsed().profiles, undefined);
  assert.equal(f.parsed().settings[bindings], undefined);
  f.install();
  for (const line of [/Codex reviews/, /./]) {
    assert.match(await f.start(), line);
    assert.deepEqual(f.parsed().settings[bindings].lead.chain, ["main"]);
  }
  // Roles that the owner wrote stay, even if they are the ones the factory would write.
  writeFileSync(f.file, both);
  f.install(false);
  await f.start();
  assert.equal(read(f.file), both);
});

// The mark is written before the file is replaced, so either file can be there after a crash.
test("after a crash the file tells whether the writer was already added", async (t) => {
  const f = await fixture(t);
  f.install();
  await f.start();
  const both = read(f.file);
  const { text, record } = earlierVersion(f.original);
  const interrupted = (file: string) => {
    writeFileSync(f.file, file);
    writeFileSync(f.record, JSON.stringify({ ...record, state: "applying" }));
    writeFileSync(f.mark, JSON.stringify({ writer: true, before: digestBytes(Buffer.from(text)) }));
  };
  interrupted(text);
  assert.match(await f.start(), /Codex writes and reviews/);
  assert.equal(f.parsed().settings[bindings].lead.chain.length, 2);
  interrupted(both);
  assert.doesNotMatch(await f.start(), /Codex writes and reviews/);
  assert.equal(read(f.file), both);
  // The owner took the writer out before the next start.
  const edited = text.replace("team1", "newteam");
  interrupted(edited);
  await f.start();
  assert.equal(read(f.file), edited);
  assert.deepEqual(JSON.parse(read(f.mark)), { writer: false });
});

test("no program, sign-out, open ticket, refused setup and chosen roles leave settings alone", async (t) => {
  const f = await fixture(t);
  assert.match(await f.start(), /Codex.*not installed/);
  f.unchanged();
  f.install(false);
  assert.match(await f.start(), /Codex.*signed/);
  f.unchanged();
  f.install();
  const rows = f.rows();
  f.putJson("rows", [{ ...rows[0], ticket: "T-1" }]);
  assert.match(await f.start(), /Codex.*ticket/);
  f.unchanged();
  f.putJson("rows", rows);
  f.put("ticket-during-setup", "");
  assert.match(await f.start(), /Codex.*ticket/);
  f.unchanged();
  f.putJson("rows", rows);
  f.put("tracker-down", "");
  assert.match(await f.start(), /Codex.*setup/);
  assert.deepEqual(f.rows(), rows);
  f.remove("tracker-down");
  assert.deepEqual(
    f
      .lines("first-setup")
      .slice(-2)
      .map((line) => JSON.parse(line).review),
    [true, false],
  );
  f.unchanged();
  const chosen = f.original.replace("settings:\n", "settings:\n  project.bindings.{role}: {lead: {chain: [main]}}\n");
  writeFileSync(f.file, chosen);
  assert.doesNotMatch(await f.start(), /Codex/);
  assert.equal(read(f.file), chosen);
});

test("withdrawal preserves later edits and the earlier work type, then retries", async (t) => {
  const f = await fixture(t);
  writeFileSync(f.file, f.original.replace("workType: ticket_without_validation", "workType: ticket_with_review"));
  f.install(true, null);
  assert.match(await f.start(), /Codex.*address/);
  assert.ok(read(f.account).includes(`codex: ${f.first}`));
  writeFileSync(f.file, read(f.file).replace("team1", "newteam"));
  f.install(false);
  await f.start();
  assert.equal(f.parsed().profiles, undefined);
  assert.equal(f.parsed().settings[bindings], undefined);
  assert.equal(f.parsed().workType, "ticket_with_review");
  assert.deepEqual(f.parsed().allowedTeamIds, ["newteam"]);
  assert.equal(JSON.parse(read(f.record)).state, "withdrawn");
  f.install();
  await f.start();
  assert.ok(f.parsed().profiles);
  f.put("fail-review", "");
  await f.start();
  assert.equal(f.parsed().profiles, undefined);
});

test("the first replacement can survive a crash without looking like an owner opt-out", async (t) => {
  const f = await fixture(t);
  f.install();
  f.put("crash-account", "");
  const up = await f.launch();
  assert.ok(up.ended());
  assert.equal(read(f.file), f.original);
  assert.ok(read(f.account).includes(address));
  assert.equal(JSON.parse(read(f.record)).state, "applying");
  f.remove("crash-account");
  await f.clean();
  await f.start();
  assert.ok(f.parsed().profiles);
  assert.equal(JSON.parse(read(f.record)).state, "applied");
  assert.equal(readdirSync(f.folder).length, 3);
});

test("an account change goes through setup before replacing the protected line", async (t) => {
  const f = await fixture(t);
  f.install();
  await f.start();
  f.install(true, second);
  assert.match(await f.start(), /updated the protected Codex account/);
  assert.deepEqual(JSON.parse(f.lines("first-setup").at(-1) ?? "{}"), { review: true, attempt: false, draft: true });
  assert.ok(read(f.account).includes(second) && !read(f.account).includes(address));
  f.install(true, null);
  await f.start();
  assert.ok(read(f.account).includes(second));
});

test("a failed check withdraws the reviewer and empty profiles keep it off", async (t) => {
  const f = await fixture(t);
  f.install();
  f.putJson("answers", { ...f.read("answers"), leaks: ["accountToken"] });
  assert.match(await f.start(), /No automatic reviewer was added.*found the run token/);
  f.install();
  await f.start();
  f.putJson("answers", { ...f.read("answers"), leaks: ["lazyModel"] });
  assert.match(await f.start(), /removed.*did not give its tool list/);
  assert.equal(f.parsed().profiles, undefined);
  writeFileSync(f.file, `${f.original}\nprofiles: {}\n`);
  f.install();
  await f.start();
  assert.deepEqual(f.parsed().profiles, {});
  assert.equal(JSON.parse(read(f.record)).state, "withdrawn");
});

test("resume refuses a crash after the database change and before either replacement", async (t) => {
  const f = await fixture(t);
  await f.start();
  f.install();
  f.put("crash-trial", "");
  assert.ok((await f.launch()).ended());
  await f.clean();
  assert.equal(read(f.file), f.original);
  assert.ok(read(f.account) === f.first);
  assert.equal(JSON.parse(read(f.record)).state, "applying");
  f.put("mounted", "");
  const resume = await f.launch("resume");
  assert.ok(resume.ended());
  assert.match(resume.text(), /pnpm factory:up/);
});
