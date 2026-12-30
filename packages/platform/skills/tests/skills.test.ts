import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { digestBytes } from "@acharapakha/factory-contracts/digest";
import { listOwnSkills, listSkills, readSkill } from "@acharapakha/factory-platform/skills";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const sha = (bytes: Uint8Array) => digestBytes(bytes).slice("sha256:".length);
const unknown = digestBytes(Buffer.from("unknown"));

function root(name: string) {
  const folder = mkdtempSync(join(tmpdir(), "skills-"));
  registerTestCleanup(() => rmSync(folder, { recursive: true }));
  mkdirSync(join(folder, name, "bin"), { recursive: true });
  writeFileSync(join(folder, name, "SKILL.md"), "a");
  writeFileSync(join(folder, name, "bin", "go"), "b", { mode: 0o700 });
  return pathToFileURL(`${folder}/`);
}

/** A refusal goes to the log, so it must be one sentence that shows no path. */
async function refused(own: URL, reason: RegExp) {
  await expect(listOwnSkills(own, () => false)).rejects.toThrow(
    expect.toSatisfy(({ message }: Error) => {
      expect(message).toMatch(reason);
      if (!(!message.includes(tmpdir()) && !/[/\n]/.test(message))) expect.unreachable(message);
      return true;
    }),
  );
}

describe("skills", () => {
  // An open ticket reads a shipped skill only at its starting digest, so a file change stops its runs. Change a digest here only when those tickets can continue.
  it("the shipped skills keep their digests", async () => {
    expect((await listSkills()).map((s) => [s.name, s.digest])).toStrictEqual([
      ["least-change", "sha256:b0a0eeda9b0bb75fece9e589f5a328093c674dadf3eedfcbe613f0f502062798"],
      ["tdd", "sha256:83bc4e045789f42dbd6fa8bff94d4ddbc16eaec87186b34949af89728f76be1c"],
    ]);
  });

  // A session host refuses files whose digest differs from the pinned one.
  it("the shipped skills are listed with the digest a session host computes", async () => {
    const skills = await listSkills();
    expect(skills.map((s) => [s.name, s.files.map((f) => f.path)])).toStrictEqual([
      ["least-change", ["SKILL.md"]],
      ["tdd", ["SKILL.md"]],
    ]);
    const [skill] = skills;
    if (!skill?.files[0]) expect.unreachable();
    const { bytes } = skill.files[0];
    expect(skill.digest).toBe(digestBytes(Buffer.from(`${sha(bytes)} - SKILL.md\n`)));
    expect(await readSkill("least-change", skill.digest)).toStrictEqual(skill.files);
  });

  it("a second root adds its skills, with paths in byte order and the executable bit", async () => {
    const roots = [root("first"), root("second")];
    const skills = await listSkills(roots);
    expect(skills.map((s) => s.name)).toStrictEqual(["first", "second"]);
    const lines = `${sha(Buffer.from("a"))} - SKILL.md\n${sha(Buffer.from("b"))} x bin/go\n`;
    expect(skills[1]?.digest).toBe(digestBytes(Buffer.from(lines)));
    if ((await readSkill("second", digestBytes(Buffer.from(lines)), roots)).length !== 2) expect.unreachable();
  });

  it("a name in two roots, an unknown name and an unknown digest are refused by name", async () => {
    await expect(listSkills([root("twice"), root("twice")])).rejects.toThrow(/"twice" is in two skill folders/);
    await expect(readSkill("absent", unknown)).rejects.toThrow(/"absent".*not installed/);
    await expect(readSkill("least-change", unknown)).rejects.toThrow(/"least-change".*not installed/);
  });

  it("own skills are read with their other files, also through links that stay inside, and none without the folder", async () => {
    const own = root("mine");
    const folder = fileURLToPath(own);
    symlinkSync("bin", join(folder, "mine", "tools"));
    symlinkSync(join(fileURLToPath(root("elsewhere")), "elsewhere"), join(folder, "linked"));
    writeFileSync(join(folder, "notes.txt"), "not a skill");
    const skills = await listOwnSkills(own, () => false);
    expect(skills.map((s) => [s.name, s.files?.map((f) => f.path).sort()])).toStrictEqual([
      ["linked", ["SKILL.md", "bin/go"]],
      ["mine", ["SKILL.md", "bin/go", "tools/go"]],
    ]);
    const [linked] = skills;
    if (!linked?.digest) expect.unreachable();
    expect<unknown>(await readSkill("linked", linked.digest, own)).toStrictEqual(linked.files);
    expect(await listOwnSkills(new URL("absent/", own), () => false)).toStrictEqual([]);
    await expect(readSkill("linked", linked.digest, new URL("absent/", own))).rejects.toThrow(
      /"linked".*not installed/,
    );
  });

  // Why: a run gets each skill in a folder of its name.
  it("an own skill with a shipped name is refused by name", async () => {
    await refused(root("tdd"), /ships a skill "tdd"/);
  });

  // Why: the run goes on without a denied skill, so nothing in its folder and no taken name may stop it.
  it("a denied own skill isn't read and has only its name", async () => {
    const own = root("mine");
    for (const name of ["broken", "tdd"]) mkdirSync(join(fileURLToPath(own), name));
    const skills = await listOwnSkills(own, (name) => name !== "mine");
    expect(skills.map((s) => [s.name, s.digest !== undefined])).toStrictEqual([
      ["broken", false],
      ["mine", true],
      ["tdd", false],
    ]);
  });

  // Why: an agent reads all files of a skill, so a link could show it any file of this user.
  it("an own skill that can't be used is refused by name and without a path", async () => {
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
      [/"gone".* can't be read/, (skill) => symlinkSync("absent", join(skill, "..", "gone"))],
      [/"two\\nlines".* small letter/, (skill) => mkdirSync(join(skill, "..", "two\nlines"))],
      [/"Loud".* small letter/, (skill) => mkdirSync(join(skill, "..", "Loud"))],
    ];
    for (const [reason, change] of cases) {
      const own = root("mine");
      change(join(fileURLToPath(own), "mine"));
      await refused(own, reason);
    }
  });

  // Why: a run that has begun needs only its own skills, whatever the user has put beside them since.
  it("a broken skill or a taken shipped name doesn't stop the reading of a skill", async () => {
    const own = root("mine");
    const [mine] = await listOwnSkills(own, () => false);
    if (!mine?.digest) expect.unreachable();
    const [shipped] = await listSkills();
    if (!shipped) expect.unreachable();
    for (const name of ["broken", shipped.name]) mkdirSync(join(fileURLToPath(own), name));
    expect<unknown>(await readSkill("mine", mine.digest, own)).toStrictEqual(mine.files);
    expect(await readSkill(shipped.name, shipped.digest, own)).toStrictEqual(shipped.files);
    writeFileSync(join(fileURLToPath(own), "mine", "SKILL.md"), "changed");
    await expect(readSkill("mine", mine.digest, own)).rejects.toThrow(/"mine".*not installed/);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
