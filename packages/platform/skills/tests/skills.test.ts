import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { pathToFileURL } from "node:url";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { listSkills, readSkill } from "@acharapakha/factory-platform/skills";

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
