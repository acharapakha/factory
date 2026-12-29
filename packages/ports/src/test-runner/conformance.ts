import { describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestRunner } from "./index.ts";

const path = "tests/total.test.mjs";
const header = 'import { test } from "node:test";\nimport { total } from "../total.mjs";\n';
const name = "includes the last entry";
const call = "t.assert.strictEqual(total([1, 2]), 3)";
const source = (body: string) => `${header}test("${name}", t => { ${body} });\n`;
function sealed(text: string) {
  const bytes = Buffer.from(text);
  return { path, bytes, digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}` };
}

/** The binding protects the literal "protected-value" as well as running the pattern scanner. */
export function testRunnerConformance(
  label: string,
  open: (timeoutMs?: number) => Promise<{ runner: TestRunner; repository: string }>,
) {
  async function fixture(timeoutMs?: number) {
    const { runner, repository } = await open(timeoutMs);
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args], {
        cwd: repository,
        encoding: "utf8",
        env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      }).trim();
    git("init", "--template=", "--initial-branch=main");
    mkdirSync(join(repository, "tests"));
    writeFileSync(join(repository, "tests", "other.test.mjs"), 'throw Error("unrelated")');
    symlinkSync(".", join(repository, "alias"));
    function commit(implementation: string, text?: string) {
      writeFileSync(join(repository, "total.mjs"), `export const total = a => ${implementation};\n`);
      if (text) writeFileSync(join(repository, path), text);
      git("add", ".");
      git("commit", "--quiet", "-m", "Update the sum");
      return git("rev-parse", "HEAD");
    }
    const base = commit("a[0]");
    return { runner, base, commit, repository, git };
  }

  describe(`test runner: ${label}`, () => {
    test("the same named assertion fails on the base and passes on the committed fix", async () => {
      const { runner, base, commit } = await fixture();
      const text =
        source(call) +
        `
import { readFileSync, writeFileSync } from "node:fs";
const mounts = readFileSync("/proc/mounts", "utf8");
if (!mounts.split("\\n").some(m => m.includes(" /workspace ") && m.includes(" ro,"))) throw Error();
if (readFileSync("/proc/net/route", "utf8").split("\\n").some(r => r.split("\\t")[1] === "00000000")) throw Error();
if (!mounts.includes(" /home/sandbox tmpfs ") || !mounts.split("\\n").some(m =>
    m.includes(" /home/sandbox ") && m.includes("size=16384k"))) throw Error();
writeFileSync("/home/sandbox/first-run", "", { flag: "wx" });
`;
      const file = sealed(text);
      const head = commit("a[0] + a[1]", text);
      const red = await runner.red(base, file);
      if (red.kind !== "red") expect.unreachable();
      expect(red.runnerDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(red).toStrictEqual({
        kind: "red",
        baseRevision: base,
        path,
        testDigest: file.digest,
        runnerDigest: red.runnerDigest,
        name,
        line: 3,
        column: (text.split("\n")[2] ?? "").indexOf("strictEqual") + 1,
      });
      expect(await runner.green(red, head)).toStrictEqual({
        ...red,
        kind: "green",
        headRevision: head,
        changedFiles: ["total.mjs"],
      });
    });

    test("only a new file under a real tests folder with the sealed bytes may run", async () => {
      const { runner, base } = await fixture();
      const file = sealed(source(call));
      for (const bad of ["/tests/x.test.mjs", "tests/../tests/x.test.mjs", "alias/tests/x.test.mjs"]) {
        expect(await runner.red(base, { ...file, path: bad })).toStrictEqual({
          kind: "refused",
          reason: "invalid_test",
        });
      }
      expect(await runner.red(base, sealed(" ".repeat(65537)))).toStrictEqual({
        kind: "refused",
        reason: "invalid_test",
      });
      expect(await runner.red(base, { ...file, path: "tests/other.test.mjs" })).toStrictEqual({
        kind: "refused",
        reason: "test_present",
      });
      expect(await runner.red(base, { ...file, bytes: Buffer.from(source("t.skip()")) })).toStrictEqual({
        kind: "refused",
        reason: "invalid_test",
      });
    });

    test("a changed file, a changed runner or a different passing assertion cannot supply green", async () => {
      const { runner, base, commit } = await fixture();
      const text = source(`if (total([1, 2]) === 3) { ${call}; } else { ${call}; }`);
      const red = await runner.red(base, sealed(text));
      if (red.kind !== "red") expect.unreachable();
      const changed = commit("a[0] + a[1]", source(call));
      expect(await runner.green(red, changed)).toStrictEqual({ kind: "refused", reason: "test_changed" });
      const different = commit("a[0] + a[1]", text);
      expect(await runner.green(red, different)).toStrictEqual({ kind: "refused", reason: "proof_mismatch" });
      const broken = commit("a[0]", text);
      expect(await runner.green(red, broken)).toStrictEqual({ kind: "refused", reason: "still_fails" });
      expect(await runner.green({ ...red, runnerDigest: `sha256:${"0".repeat(64)}` }, broken)).toStrictEqual({
        kind: "refused",
        reason: "proof_mismatch",
      });
    });

    test("checkout conversion cannot hide a change to the committed blob", async () => {
      const { runner, base, commit, repository } = await fixture();
      const text = source(call).replaceAll("\n", "\r\n");
      const red = await runner.red(base, sealed(text));
      if (red.kind !== "red") expect.unreachable();
      writeFileSync(join(repository, ".gitattributes"), "tests/*.mjs text eol=crlf\n");
      const head = commit("a[0] + a[1]", text);
      expect(await runner.green(red, head)).toStrictEqual({ kind: "refused", reason: "test_changed" });
    });

    test("protected test bytes and names assembled at run time are withheld", async () => {
      const { runner, base } = await fixture();
      const file = source(call);
      for (const text of [
        `${file}// protected-value`,
        file.replace(`"${name}"`, '"protected-" + "value"'),
        file.replace(`"${name}"`, '"ya29." + "a".repeat(24)'),
      ]) {
        expect(await runner.red(base, sealed(text))).toStrictEqual({ kind: "refused", reason: "withheld" });
      }
    });

    test("skips, build errors and printed results cannot stand in for an assertion", async () => {
      const { runner, base } = await fixture();
      for (const body of ["t.skip()", "const =", `console.log("not ok 1"); ${call}`, "throw Error()", ""]) {
        expect(await runner.red(base, sealed(source(body)))).toStrictEqual({ kind: "refused", reason: "inconclusive" });
      }
      expect(await runner.red(base, sealed(source("t.assert.strictEqual(total([1]), 1)")))).toStrictEqual({
        kind: "refused",
        reason: "already_passes",
      });
    });

    test("a tag object is not the base commit", async () => {
      const { runner, git } = await fixture();
      git("tag", "-a", "base", "-m", "Base");
      expect(await runner.red(git("rev-parse", "base"), sealed(source(call)))).toStrictEqual({
        kind: "refused",
        reason: "unavailable",
      });
    });

    test("green lists changes beside the sealed test even when only a helper fixes the result", async () => {
      const { runner, repository, git } = await fixture();
      const put = (file: string, value: string) => writeFileSync(join(repository, file), value);
      const save = () => {
        git("add", ".");
        git("commit", "--quiet", "-m", "Update the helper");
        return git("rev-parse", "HEAD");
      };
      mkdirSync(join(repository, "pkg/tests"), { recursive: true });
      put("pkg/package.json", "{}");
      put("pkg/tests/helper.mjs", "export const expected = 3");
      put("pkg/old", "");
      const base = save();
      const text =
        'import { expected } from "./helper.mjs";\n' +
        source(call.replace(", 3", ", expected")).replace("../total", "../../total");
      const file = { ...sealed(text), path: `pkg/${path}` };
      const red = await runner.red(base, file);
      if (red.kind !== "red") expect.unreachable();
      put(file.path, text);
      put("pkg/tests/helper.mjs", "export const expected = 1");
      put("outside", "");
      git("mv", "pkg/old", "pkg/new");
      const head = save();
      expect(await runner.green(red, head, AbortSignal.abort())).toStrictEqual({
        kind: "refused",
        reason: "cancelled",
      });
      const green = await runner.green(red, head);
      if (green.kind !== "green") expect.unreachable();
      expect(green.changedFiles).toStrictEqual(["pkg/new", "pkg/old", "pkg/tests/helper.mjs"]);
      put("pkg/protected-value", "");
      expect(await runner.green(red, save())).toStrictEqual({ kind: "refused", reason: "withheld" });
    });

    test("the assertion must come from the sealed file even at a matching position", async () => {
      const { runner, repository, commit } = await fixture();
      const helper = "export function check(t) { t.assert.strictEqual(1, 3) }";
      writeFileSync(join(repository, "tests/helper.mjs"), helper);
      const base = commit("a[0]");
      const text = `//${helper.slice(2)}\nimport { check } from "./helper.mjs";\n${source("check(t)")}`;
      expect(await runner.red(base, sealed(text))).toStrictEqual({ kind: "refused", reason: "inconclusive" });
    });

    test("the reported position must point to strictEqual in the sealed bytes", async () => {
      const { runner, base } = await fixture();
      for (const lineOffset of [998, 0]) {
        const text =
          'import vm from "node:vm";\n' +
          source(
            `vm.runInThisContext("(t) => t.assert.strictEqual(1, 3)", {filename: import.meta.url, lineOffset: ${lineOffset}})(t)`,
          );
        expect(await runner.red(base, sealed(text))).toStrictEqual({ kind: "refused", reason: "inconclusive" });
      }
    });

    test("two tests with the same name cannot supply a single result", async () => {
      const { runner, base } = await fixture();
      const text = source(call) + source(call).slice(header.length);
      expect(await runner.red(base, sealed(text))).toStrictEqual({ kind: "refused", reason: "inconclusive" });
    });

    test("a hung test ends at the deadline", async () => {
      const { runner, base } = await fixture(1000);
      expect(await runner.red(base, sealed(source("while (true) {}")))).toStrictEqual({
        kind: "refused",
        reason: "timeout",
      });
    });
  });
}
