import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { changeProjectFile, machineDefaults, reviewFile } from "../../../packages/features/projects/src/api/index.ts";
import { readProjectYaml } from "../../../packages/features/projects/src/project-yaml.ts";
import { loadPacks } from "../../../packages/platform/packs/src/index.ts";
import { checkReviewRecords, reviewAccounts } from "../auto-review.ts";
import type { LocalProject } from "../factory.ts";
import { id, PROJECT } from "./home.ts";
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
  const launch = (verb = "up") => {
    const checked = join(f.root, "answers.last");
    if (existsSync(checked)) f.remove("answers.last");
    return f.launch(verb, () => existsSync(checked));
  };
  const start = async (verb = "up") => {
    const up = await launch(verb);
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
  return { ...f, launch, start, file, account, folder, record, original, first, install, parsed, unchanged };
}

test("keep other providers and a known address, and treat an unusable address as none", () => {
  const before = "agy: another@example.invalid\ncodex: prior@example.invalid\nclaude: primary@example.invalid\n";
  assert.ok(reviewAccounts(before).next === before);
  assert.ok(reviewAccounts(before, address).next === before.replace("prior@example.invalid", address));
  assert.ok(reviewAccounts(before, `${address}\n`).next === before);
  const alone = "primary@example.invalid\n";
  assert.deepEqual(reviewAccounts(alone, "not an address"), reviewAccounts(alone));
});

test("even empty profiles are a choice, but an empty role chain is not", () => {
  assert.ok(reviewFile("profiles: {}").chosen);
  const empty = "settings:\n  project.bindings.{role}: {lead: {chain: []}}";
  assert.ok(!reviewFile(empty).chosen);
  const profiles = { reviewer: { provider: "codex" } };
  const roles = { validator: { chain: ["reviewer"], distinct_provider_from: "lead" } };
  const text = reviewFile(empty).edit("ticket_with_review", { profiles, bindings: roles });
  assert.ok(reviewFile(text).chosen);
});

test("a damaged record names the way to keep the reviewer off only where no roles are chosen", (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "review-record-")));
  t.after(() => rmSync(home, { recursive: true }));
  const folder = join(home, "automatic-review");
  mkdirSync(folder, { mode: 0o700 });
  const file = join(home, "project.yaml");
  const said = (text: string) => {
    writeFileSync(file, text);
    writeFileSync(join(folder, `${id(1)}.json`), "damaged", { mode: 0o600 });
    const lines: string[] = [];
    const project = { projectId: id(1), label: "demo", file } as LocalProject;
    checkReviewRecords(home, [project], "after setup", (line) => lines.push(line));
    return lines.join("\n");
  };
  assert.match(said("workType: ticket_without_validation\n"), /set aside.*\nTo keep Codex review off/);
  assert.doesNotMatch(said("profiles: {}\n"), /To keep Codex review off/);
  const own = `p-${id(1).slice(0, 8)}`;
  const profile = "{ provider: claude, model: another, effort: low, modelClass: coding }";
  const roles = `settings: { "${bindings}": { lead: { chain: [${own}] } } }`;
  const separate = `projectId: ${id(1)}\nworkType: ticket_without_validation\nprofiles: { ${own}: ${profile} }\n${roles}\n`;
  assert.match(said(separate), /can add Codex again.*keep the project's own profile/);
  assert.doesNotMatch(said(separate), /profiles: \{\}/);
});

test("setup, runner and resume agree on the new roles and a second start writes nothing", async (t) => {
  const f = await fixture(t);
  f.install();
  const text = await f.start();
  assert.match(text, /factory.*codex-fixture.*profiles: \{\}.*ticket_without_validation/);
  const project = f.parsed();
  const [reviewer = "", writer = "", ...rest] = Object.keys(project.profiles);
  assert.match(reviewer, /^codex-review-[a-f0-9]{8}$/);
  assert.match(writer, /^codex-write-[a-f0-9]{8}$/);
  assert.deepEqual(rest, []);
  assert.equal(project.projectId, PROJECT);
  assert.equal(project.profileId, "main");
  assert.equal(project.workType, "ticket_with_review");
  assert.deepEqual(project.settings[bindings], {
    lead: { chain: ["main", writer] },
    validator: { chain: [reviewer, "main-review"], distinct_provider_from: "lead" },
  });
  assert.deepEqual(project.profiles[reviewer], { provider: "codex", model, effort: "medium", modelClass: "review" });
  assert.deepEqual(project.profiles[writer], { provider: "codex", model, effort: "medium", modelClass: "coding" });
  assert.ok(read(f.file).includes("# The Linear teams"));
  assert.ok(read(f.account).trim() === `claude: ${f.first}\ncodex: ${address}`);
  assert.deepEqual(
    f.lines("first-setup").map((line) => JSON.parse(line).review),
    [true],
  );
  for (const name of [reviewer, writer]) assert.deepEqual(f.read("first-profiles")[name], project.profiles[name]);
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

// Why: projects from before Codex could write must need no edit. Only a file with roles of its own is left alone.
test("two projects that were set up long ago both get both roles, each once its open ticket has ended", async (t) => {
  const f = await fixture(t);
  f.projectFile(2, (text) => text.replace("workType: ticket_without_validation", "workType: ticket_with_review"));
  const other = join(f.at.home, "projects/repo2.yaml");
  const files = [f.file, other];
  const start = async () => {
    const up = await f.launch();
    assert.ok(!up.ended(), up.text());
    assert.deepEqual(f.readiness().ready.toSorted(), [PROJECT, id(2)]);
    await up.stop();
    return up.text();
  };
  const rolesOf = (file: string) => {
    const yaml = readProjectYaml(read(file));
    assert.ok(yaml.ok);
    const { settings, workType } = yaml.value.doc.toJS();
    const { lead, validator } = settings[bindings] ?? {};
    return [workType, lead?.chain.map((name: string) => name.slice(0, 11)), validator?.chain.length];
  };
  const both = ["ticket_with_review", ["main", "codex-write"], 2];
  await start();
  const old = files.map(read);
  await start();
  assert.deepEqual(files.map(read), old);
  f.install();
  const rows = f.rows();
  f.putJson(
    "rows",
    rows.map((row) => (row.projectId === id(2) ? { ...row, ticket: "T-1" } : row)),
  );
  assert.match(await start(), /repo2.*open ticket/);
  assert.deepEqual(rolesOf(f.file), both);
  assert.equal(read(other), old[1]);
  f.putJson(
    "rows",
    f.rows().map((row) => ({ ...row, ticket: undefined })),
  );
  await start();
  assert.deepEqual(files.map(rolesOf), [both, both]);
  const placed = files.map(read);
  await start();
  assert.deepEqual(files.map(read), placed);
});

test("an owner who takes the writer out keeps only the reviewer, also after Codex was away", async (t) => {
  const f = await fixture(t);
  f.install();
  await f.start();
  const project = f.parsed();
  const [reviewer = "", writer = ""] = Object.keys(project.profiles);
  const { [writer]: _, ...profiles } = project.profiles;
  const roles = { lead: { chain: ["main"] }, validator: { chain: [reviewer], distinct_provider_from: "lead" } };
  const only = reviewFile(read(f.file)).edit("ticket_with_review", { profiles, bindings: roles });
  writeFileSync(f.file, only);
  await f.start();
  assert.equal(read(f.file), only);
  f.install(false);
  assert.match(await f.start(), /removed/);
  assert.equal(f.parsed().profiles, undefined);
  f.install();
  assert.match(await f.start(), /Codex reviews/);
  assert.deepEqual(f.parsed().settings[bindings], roles);
});

test("roles that the owner put back by hand can be turned off again", async (t) => {
  const f = await fixture(t);
  f.install();
  await f.start();
  const both = read(f.file);
  f.install(false);
  assert.match(await f.start(), /removed/);
  const without = read(f.file);
  writeFileSync(f.file, both);
  f.install();
  await f.start();
  assert.equal(read(f.file), both);
  writeFileSync(f.file, without);
  assert.match(await f.start(), /turned off/);
  assert.equal(read(f.file), without);
});

test("no program, sign-out, open ticket, refused setup and chosen roles leave settings alone", async (t) => {
  const f = await fixture(t);
  assert.match(await f.start(), /Codex.*not installed/);
  f.unchanged();
  f.install(false);
  assert.match(await f.start(), /Codex.*signed/);
  f.unchanged();
  f.install();
  const launches = f.lines("answers.launches").length;
  const rows = f.rows();
  f.putJson("rows", [{ ...rows[0], ticket: "T-1" }]);
  assert.match(await f.start(), /Codex.*ticket/);
  f.unchanged();
  assert.equal(f.lines("answers.launches").length, launches);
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
  assert.equal(readdirSync(f.folder).length, 2);
});

test("an account change goes through setup before replacing the protected line", async (t) => {
  const f = await fixture(t);
  f.install();
  await f.start();
  const before = read(f.file);
  f.putJson("rows", [{ ...f.rows()[0], ticket: "open" }]);
  f.install(true, second);
  f.put("fail-review", "");
  const failed = await f.start();
  assert.match(failed, /new Codex account is not protected yet/);
  assert.doesNotMatch(failed, /stays as it is/);
  assert.ok(read(f.account).includes(address) && !read(f.account).includes(second));
  // Only a start that reached the check gets more than the usual twenty seconds.
  const now = Date.now;
  const clock = t.mock.method(Date, "now", () => now() + (existsSync(join(f.root, "answers.last")) ? 21_000 : 0));
  const updated = await f.start();
  clock.mock.restore();
  assert.match(updated, /updated the protected Codex account/);
  assert.doesNotMatch(updated, /stays as it is/);
  assert.equal(read(f.file), before);
  assert.deepEqual(JSON.parse(f.lines("first-setup").at(-1) ?? "{}"), { review: true, attempt: false, draft: true });
  assert.ok(read(f.account).includes(second) && !read(f.account).includes(address));
  f.install(true, null);
  await f.start();
  assert.ok(read(f.account).includes(second));
});

test("a project keeps its own Claude profile when Codex signs out, and gets the reviewer back", async (t) => {
  const f = await fixture(t);
  f.install();
  await f.start();
  const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
  const changed = changeProjectFile(read(f.file), { model: "another", effort: "low" }, ["main"], defaults);
  assert.ok(changed.ok);
  writeFileSync(f.file, changed.value.text);
  await f.start();
  assert.equal(read(f.file), changed.value.text);
  const reviewed = f.parsed();
  f.install(false);
  assert.match(await f.start(), /removed/);
  const project = f.parsed();
  const lead = changed.value.ownProfile;
  assert.ok(lead);
  assert.deepEqual(project.settings[bindings], { lead: { chain: [lead] } });
  assert.deepEqual(project.profiles, {
    [lead]: { provider: "claude", model: "another", effort: "low", modelClass: "coding" },
  });
  // The factory wrote that profile, so it is no choice against a reviewer.
  f.install();
  assert.ok((await f.start()).includes(`keep only the profile ${lead} and its lead role`));
  assert.deepEqual(f.parsed(), reviewed);
  // The owner does what the message says.
  writeFileSync(f.file, reviewFile(read(f.file)).edit("ticket_without_validation"));
  const off = read(f.file);
  assert.match(await f.start(), /stay off/);
  assert.equal(read(f.file), off);
  assert.deepEqual(f.parsed().profiles, project.profiles);
});

test("a full start sets a damaged record aside and resumes only projects that completed setup", async (t) => {
  const f = await fixture(t);
  f.install();
  await f.start();
  const before = read(f.file);
  const unfinished = join(f.folder, `${id(2)}.json`);
  writeFileSync(unfinished, JSON.stringify({ ...JSON.parse(read(f.record)), projectId: id(2), state: "applying" }), {
    mode: 0o600,
  });
  f.projectFile(2);
  f.put("fail-setup", "");
  writeFileSync(f.record, "unreadable contents");
  f.install(false);
  const text = await f.start();
  assert.doesNotMatch(text, /unreadable contents/);
  assert.match(text, /set aside.*Codex review record/);
  assert.doesNotMatch(text, /To keep Codex review off/);
  assert.ok(!existsSync(f.record));
  const saved = readdirSync(f.folder).find((name) => read(join(f.folder, name)) === "unreadable contents");
  assert.ok(saved);
  assert.equal(statSync(join(f.folder, saved)).mode & 0o777, 0o600);
  assert.equal(JSON.parse(read(unfinished)).state, "applying");
  f.put("mounted", "");
  await f.start("resume");
  await f.start();
  assert.equal(read(f.file), before);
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
