import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { listOwnSkills, listSkills, readSkill } from "@acharapakha/factory-platform/skills";

const sha = (bytes: Uint8Array) => digestBytes(bytes).slice("sha256:".length);
const unknown = digestBytes(Buffer.from("unknown"));

function root(t: TestContext, name: string) {
  const folder = mkdtempSync(join(tmpdir(), "skills-"));
  t.after(() => rmSync(folder, { recursive: true }));
  mkdirSync(join(folder, name, "bin"), { recursive: true });
  writeFileSync(join(folder, name, "SKILL.md"), "a");
  writeFileSync(join(folder, name, "bin", "go"), "b", { mode: 0o700 });
  return pathToFileURL(`${folder}/`);
}

// A session host refuses files whose digest differs from the pinned one.
test("the shipped skills are listed with the digest a session host computes", async () => {
  const skills = await listSkills();
  assert.deepEqual(
    skills.map((s) => [s.name, s.files.map((f) => f.path)]),
    [
      ["least-change", ["SKILL.md"]],
      ["tdd", ["SKILL.md"]],
    ],
  );
  const [skill] = skills;
  assert.ok(skill?.files[0]);
  const { bytes } = skill.files[0];
  assert.equal(skill.digest, digestBytes(Buffer.from(`${sha(bytes)} - SKILL.md\n`)));
  assert.deepEqual(await readSkill("least-change", skill.digest), skill.files);
});

test("a second root adds its skills, with paths in byte order and the executable bit", async (t) => {
  const roots = [root(t, "first"), root(t, "second")];
  const skills = await listSkills(roots);
  assert.deepEqual(
    skills.map((s) => s.name),
    ["first", "second"],
  );
  const lines = `${sha(Buffer.from("a"))} - SKILL.md\n${sha(Buffer.from("b"))} x bin/go\n`;
  assert.equal(skills[1]?.digest, digestBytes(Buffer.from(lines)));
  assert.equal((await readSkill("second", digestBytes(Buffer.from(lines)), roots)).length, 2);
});

test("a name in two roots, an unknown name and an unknown digest are refused by name", async (t) => {
  await assert.rejects(listSkills([root(t, "twice"), root(t, "twice")]), /"twice" is in two skill folders/);
  await assert.rejects(readSkill("absent", unknown), /"absent".*not installed/);
  await assert.rejects(readSkill("least-change", unknown), /"least-change".*not installed/);
});

/** A refusal goes to the log, so it must be one sentence that shows no path. */
async function refused(own: URL, reason: RegExp) {
  await assert.rejects(
    listOwnSkills(own, () => false),
    ({ message }: Error) => {
      assert.match(message, reason);
      assert.ok(!message.includes(tmpdir()) && !/[/\n]/.test(message), message);
      return true;
    },
  );
}

test("own skills are read with their other files, also through links that stay inside, and none without the folder", async (t) => {
  const own = root(t, "mine");
  const folder = fileURLToPath(own);
  symlinkSync("bin", join(folder, "mine", "tools"));
  symlinkSync(join(fileURLToPath(root(t, "elsewhere")), "elsewhere"), join(folder, "linked"));
  writeFileSync(join(folder, "notes.txt"), "not a skill");
  const skills = await listOwnSkills(own, () => false);
  assert.deepEqual(
    skills.map((s) => [s.name, s.files?.map((f) => f.path).sort()]),
    [
      ["linked", ["SKILL.md", "bin/go"]],
      ["mine", ["SKILL.md", "bin/go", "tools/go"]],
    ],
  );
  const [linked] = skills;
  assert.ok(linked?.digest);
  assert.deepEqual(await readSkill("linked", linked.digest, own), linked.files);
  assert.deepEqual(await listOwnSkills(new URL("absent/", own), () => false), []);
  await assert.rejects(readSkill("linked", linked.digest, new URL("absent/", own)), /"linked".*not installed/);
});

// Why: a run gets each skill in a folder of its name.
test("an own skill with a shipped name is refused by name", async (t) => {
  await refused(root(t, "tdd"), /ships a skill "tdd"/);
});

// Why: the run goes on without a denied skill, so nothing in its folder and no taken name may stop it.
test("a denied own skill isn't read and has only its name", async (t) => {
  const own = root(t, "mine");
  for (const name of ["broken", "tdd"]) mkdirSync(join(fileURLToPath(own), name));
  const skills = await listOwnSkills(own, (name) => name !== "mine");
  assert.deepEqual(
    skills.map((s) => [s.name, s.digest !== undefined]),
    [
      ["broken", false],
      ["mine", true],
      ["tdd", false],
    ],
  );
});

// Why: an agent reads all files of a skill, so a link could show it any file of this user.
test("an own skill that can't be used is refused by name and without a path", async (t) => {
  const cases: [reason: RegExp, change: (skill: string) => void][] = [
    [/"mine" can't be used: it has no SKILL\.md/, (skill) => rmSync(join(skill, "SKILL.md"))],
    [/"mine".* leads out/, (skill) => symlinkSync(tmpdir(), join(skill, "bin", "out"))],
    // The name of this folder begins with that of the skill.
    [
      /"mine".* leads out/,
      (skill) => {
        mkdirSync(`${skill}-other`);
        writeFileSync(join(`${skill}-other`, "SKILL.md"), "other");
        symlinkSync("../mine-other/SKILL.md", join(skill, "out"));
      },
    ],
    [/"mine".* a folder around it/, (skill) => symlinkSync("..", join(skill, "bin", "up"))],
    [/"mine".* can't be read/, (skill) => symlinkSync("absent", join(skill, "gone"))],
    [/"mine".* neither a file nor a folder/, (skill) => execFileSync("mkfifo", [join(skill, "pipe")])],
    [/"gone".* can't be read/, (skill) => symlinkSync("absent", join(skill, "..", "gone"))],
    [/"two\\nlines".* small letter/, (skill) => mkdirSync(join(skill, "..", "two\nlines"))],
    [/"Loud".* small letter/, (skill) => mkdirSync(join(skill, "..", "Loud"))],
  ];
  for (const [reason, change] of cases) {
    const own = root(t, "mine");
    change(join(fileURLToPath(own), "mine"));
    await refused(own, reason);
  }
});

// Why: a run that has begun needs only its own skills, whatever the user has put beside them since.
test("a broken skill or a taken shipped name doesn't stop the reading of a skill", async (t) => {
  const own = root(t, "mine");
  const [mine] = await listOwnSkills(own, () => false);
  assert.ok(mine?.digest);
  const [shipped] = await listSkills();
  assert.ok(shipped);
  for (const name of ["broken", shipped.name]) mkdirSync(join(fileURLToPath(own), name));
  assert.deepEqual(await readSkill("mine", mine.digest, own), mine.files);
  assert.deepEqual(await readSkill(shipped.name, shipped.digest, own), shipped.files);
  writeFileSync(join(fileURLToPath(own), "mine", "SKILL.md"), "changed");
  await assert.rejects(readSkill("mine", mine.digest, own), /"mine".*not installed/);
});
