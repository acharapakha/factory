import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import release from "../client-release.json" with { type: "json" };

const CONTRACTS = resolve(import.meta.dirname, "..");
const CLI = join(CONTRACTS, "scripts/client-package.ts");

test("the tarball installs with working HTTP and words entries, types, and Apple inputs", (t) => {
  const clean = mkdtempSync(join(tmpdir(), "factory-client-test-"));
  t.after(() => rmSync(clean, { recursive: true, force: true }));
  execFileSync(process.execPath, [CLI, "build", clean], { stdio: "pipe" });
  writeFileSync(join(clean, "package.json"), '{"type":"module","private":true}\n');
  execFileSync(
    "npm",
    [
      "install",
      "--offline",
      "--ignore-scripts",
      "--no-audit",
      "--cache",
      join(clean, "cache"),
      `./factory-client-${release.version}.tgz`,
    ],
    { cwd: clean, stdio: "pipe" },
  );

  const folder = join(clean, "node_modules/@acharapakha/factory-client");
  const file = (path: string) => readFileSync(join(folder, path), "utf8");
  const contractFile = (path: string) => readFileSync(join(CONTRACTS, path), "utf8");
  assert.equal(file("http/openapi.public.v1.json"), contractFile("documents/openapi.public.v1.json"));
  assert.equal(file("words/words.json"), contractFile("src/words/en.json"));
  const apple: { swift: string; cases: string } = JSON.parse(
    execFileSync(process.execPath, [join(CONTRACTS, "../../scripts/apple-words.ts")], { encoding: "utf8" }),
  );
  assert.equal(file("words/Words.swift"), apple.swift);
  assert.equal(file("cases/words.json"), apple.cases);
  assert.equal(file("cases/board.json"), contractFile("fixtures/clients/board-cases.json"));
  for (const example of [
    "bootstrap/VersionsResponse/two-families.json",
    "commands/CommandReceipt/accepted-pending.json",
    "work/WorkList/two-items.json",
    "human-desk/ApprovalMark/basic.json",
    "settings/EffectiveSettings/configuration.json",
  ]) {
    assert.equal(file(`examples/${example}`), contractFile(`fixtures/valid/${example}`));
  }
  assert.equal(existsSync(join(folder, "examples/session/SessionProbeResult")), false);
  assert.equal(existsSync(join(folder, "http/openapi.instance.v1.json")), false);
  assert.equal(JSON.parse(file("package.json")).dependencies, undefined);
  const runtime = join(clean, "consumer.mjs");
  writeFileSync(
    runtime,
    `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ApiError, createClient, canonicalJson } from "@acharapakha/factory-client/sdk";
import { PROGRAM, reasonText } from "@acharapakha/factory-client/words";
import board from "@acharapakha/factory-client/cases/board.json" with { type: "json" };
assert.ok(board.cases.length);
const result = JSON.parse(readFileSync(${JSON.stringify(join(folder, "examples/bootstrap/VersionsResponse/two-families.json"))}, "utf8")).value;
const client = createClient({ baseUrl: "https://example.com" });
globalThis.fetch = async () => Response.json(result);
assert.deepEqual(await client.getVersions(), result);
globalThis.fetch = async () => Response.json({ ...result, unexpected: true });
await assert.rejects(client.getVersions(), /Invalid API response/);
assert.equal(canonicalJson({ b: 2, a: 1 }), '{"a":1,"b":2}');
assert.match(reasonText("writer_finished"), /writer has finished/);
assert.match(PROGRAM, /^node /);
`,
  );
  execFileSync(process.execPath, [runtime], { cwd: clean, stdio: "pipe" });

  // Typecheck from outside the workspace without Node or the engine's dependencies in scope.
  const consumer = join(clean, "consumer.mts");
  writeFileSync(
    consumer,
    `
import { ApiError, createClient, canonicalJson } from "@acharapakha/factory-client/sdk";
import { PROGRAM, reasonText } from "@acharapakha/factory-client/words";
const client = createClient({ baseUrl: "https://example.com" });
const work = await client.getWorkStatus("item");
const project: string = work.projectId;
const message: string = reasonText("writer_finished");
const program: string = PROGRAM;
const error: typeof ApiError = ApiError;
const json: string = canonicalJson({ project });
`,
  );
  execFileSync(
    join(CONTRACTS, "../../node_modules/.bin/tsc"),
    ["--ignoreConfig", "--noEmit", "--strict", "--target", "es2024", "--module", "nodenext", consumer],
    { cwd: clean, stdio: "pipe" },
  );
});

test("release checks reject an unchanged version, removed words, and removed placeholders", (t) => {
  const words: { status: Record<string, unknown> } = JSON.parse(
    readFileSync(join(CONTRACTS, "src/words/en.json"), "utf8"),
  );
  const repo = mkdtempSync(join(tmpdir(), "factory-client-base-"));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const files = join(repo, "packages/contracts");
  mkdirSync(join(files, "src/words"), { recursive: true });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  git("init");
  const check = (version: string, digest: string, vocabulary: object, failure: RegExp) => {
    writeFileSync(join(files, "client-release.json"), JSON.stringify({ version, digest }));
    writeFileSync(join(files, "src/words/en.json"), JSON.stringify(vocabulary));
    git("add", ".");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "Record client release",
      "--allow-empty",
    );
    const result = spawnSync(process.execPath, [CLI, "check", "--base", "HEAD"], {
      encoding: "utf8",
      env: { ...process.env, GIT_DIR: join(repo, ".git") },
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, failure);
  };
  check(release.version, "0".repeat(64), words, /Client package changed at version/);
  check(release.version, release.digest, { ...words, removed: "A previous word" }, /lost word key removed/);
  check(
    release.version,
    release.digest,
    {
      ...words,
      status: { ...words.status, nobody: "A previous text with {missing}" },
    },
    /lost placeholder \{missing\}/,
  );
});
