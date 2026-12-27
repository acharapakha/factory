import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, type TestContext, test } from "node:test";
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
  open: (t: TestContext, timeoutMs?: number) => Promise<{ runner: TestRunner; repository: string }>,
) {
  async function fixture(t: TestContext, timeoutMs?: number) {
    const { runner, repository } = await open(t, timeoutMs);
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
    test("the same named assertion fails on the base and passes on the committed fix", async (t) => {
      const { runner, base, commit } = await fixture(t);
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
      assert.equal(red.kind, "red");
      assert.match(red.runnerDigest, /^sha256:[0-9a-f]{64}$/);
      assert.deepEqual(red, {
        kind: "red",
        baseRevision: base,
        path,
        testDigest: file.digest,
        runnerDigest: red.runnerDigest,
        name,
        line: 3,
        column: (text.split("\n")[2] ?? "").indexOf("strictEqual") + 1,
      });
      assert.deepEqual(await runner.green(red, head), {
        ...red,
        kind: "green",
        headRevision: head,
        changedFiles: ["total.mjs"],
      });
    });

    test("only a new file under a real tests folder with the sealed bytes may run", async (t) => {
      const { runner, base } = await fixture(t);
      const file = sealed(source(call));
      for (const bad of ["/tests/x.test.mjs", "tests/../tests/x.test.mjs", "alias/tests/x.test.mjs"]) {
        assert.deepEqual(await runner.red(base, { ...file, path: bad }), { kind: "refused", reason: "invalid_test" });
      }
      assert.deepEqual(await runner.red(base, sealed(" ".repeat(65537))), { kind: "refused", reason: "invalid_test" });
      assert.deepEqual(await runner.red(base, { ...file, path: "tests/other.test.mjs" }), {
        kind: "refused",
        reason: "test_present",
      });
      assert.deepEqual(await runner.red(base, { ...file, bytes: Buffer.from(source("t.skip()")) }), {
        kind: "refused",
        reason: "invalid_test",
      });
    });

    test("a changed file, a changed runner or a different passing assertion cannot supply green", async (t) => {
      const { runner, base, commit } = await fixture(t);
      const text = source(`if (total([1, 2]) === 3) { ${call}; } else { ${call}; }`);
      const red = await runner.red(base, sealed(text));
      assert.equal(red.kind, "red");
      const changed = commit("a[0] + a[1]", source(call));
      assert.deepEqual(await runner.green(red, changed), { kind: "refused", reason: "test_changed" });
      const different = commit("a[0] + a[1]", text);
      assert.deepEqual(await runner.green(red, different), { kind: "refused", reason: "proof_mismatch" });
      const broken = commit("a[0]", text);
      assert.deepEqual(await runner.green(red, broken), { kind: "refused", reason: "still_fails" });
      assert.deepEqual(await runner.green({ ...red, runnerDigest: `sha256:${"0".repeat(64)}` }, broken), {
        kind: "refused",
        reason: "proof_mismatch",
      });
    });

    test("checkout conversion cannot hide a change to the committed blob", async (t) => {
      const { runner, base, commit, repository } = await fixture(t);
      const text = source(call).replaceAll("\n", "\r\n");
      const red = await runner.red(base, sealed(text));
      assert.equal(red.kind, "red");
      writeFileSync(join(repository, ".gitattributes"), "tests/*.mjs text eol=crlf\n");
      const head = commit("a[0] + a[1]", text);
      assert.deepEqual(await runner.green(red, head), { kind: "refused", reason: "test_changed" });
    });

    test("protected test bytes and names assembled at run time are withheld", async (t) => {
      const { runner, base } = await fixture(t);
      const file = source(call);
      for (const text of [
        `${file}// protected-value`,
        file.replace(`"${name}"`, '"protected-" + "value"'),
        file.replace(`"${name}"`, '"ya29." + "a".repeat(24)'),
      ]) {
        assert.deepEqual(await runner.red(base, sealed(text)), { kind: "refused", reason: "withheld" });
      }
    });

    test("skips, build errors and printed results cannot stand in for an assertion", async (t) => {
      const { runner, base } = await fixture(t);
      for (const body of ["t.skip()", "const =", `console.log("not ok 1"); ${call}`, "throw Error()", ""]) {
        assert.deepEqual(await runner.red(base, sealed(source(body))), { kind: "refused", reason: "inconclusive" });
      }
      assert.deepEqual(await runner.red(base, sealed(source("t.assert.strictEqual(total([1]), 1)"))), {
        kind: "refused",
        reason: "already_passes",
      });
    });

    test("a tag object is not the base commit", async (t) => {
      const { runner, git } = await fixture(t);
      git("tag", "-a", "base", "-m", "Base");
      assert.deepEqual(await runner.red(git("rev-parse", "base"), sealed(source(call))), {
        kind: "refused",
        reason: "unavailable",
      });
    });

    test("green lists changes beside the sealed test even when only a helper fixes the result", async (t) => {
      const { runner, repository, git } = await fixture(t);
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
      assert.equal(red.kind, "red");
      put(file.path, text);
      put("pkg/tests/helper.mjs", "export const expected = 1");
      put("outside", "");
      git("mv", "pkg/old", "pkg/new");
      const head = save();
      assert.deepEqual(await runner.green(red, head, AbortSignal.abort()), { kind: "refused", reason: "cancelled" });
      const green = await runner.green(red, head);
      assert.equal(green.kind, "green");
      assert.deepEqual(green.changedFiles, ["pkg/new", "pkg/old", "pkg/tests/helper.mjs"]);
      put("pkg/protected-value", "");
      assert.deepEqual(await runner.green(red, save()), { kind: "refused", reason: "withheld" });
    });

    test("the assertion must come from the sealed file even at a matching position", async (t) => {
      const { runner, repository, commit } = await fixture(t);
      const helper = "export function check(t) { t.assert.strictEqual(1, 3) }";
      writeFileSync(join(repository, "tests/helper.mjs"), helper);
      const base = commit("a[0]");
      const text = `//${helper.slice(2)}\nimport { check } from "./helper.mjs";\n${source("check(t)")}`;
      assert.deepEqual(await runner.red(base, sealed(text)), { kind: "refused", reason: "inconclusive" });
    });

    test("the reported position must point to strictEqual in the sealed bytes", async (t) => {
      const { runner, base } = await fixture(t);
      for (const lineOffset of [998, 0]) {
        const text =
          'import vm from "node:vm";\n' +
          source(
            `vm.runInThisContext("(t) => t.assert.strictEqual(1, 3)", {filename: import.meta.url, lineOffset: ${lineOffset}})(t)`,
          );
        assert.deepEqual(await runner.red(base, sealed(text)), { kind: "refused", reason: "inconclusive" });
      }
    });

    test("two tests with the same name cannot supply a single result", async (t) => {
      const { runner, base } = await fixture(t);
      const text = source(call) + source(call).slice(header.length);
      assert.deepEqual(await runner.red(base, sealed(text)), { kind: "refused", reason: "inconclusive" });
    });

    test("a hung test ends at the deadline", async (t) => {
      const { runner, base } = await fixture(t, 1000);
      assert.deepEqual(await runner.red(base, sealed(source("while (true) {}"))), {
        kind: "refused",
        reason: "timeout",
      });
    });
  });
}
