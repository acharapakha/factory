import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import release from "../client-release.json" with { type: "json" };
import { checkVersion, lastReleased } from "../scripts/client-check.ts";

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

// Clients pin a version. One that hides a change, or calls a new word a correction, misleads them.
test("the version has to fit what changed since the last release", (t) => {
  const root = mkdtempSync(join(tmpdir(), "factory-client-versions-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const words = { prefixes: [{ start: "a", text: "A" }], status: { done: "Done in {time}" } };
  const http = { paths: { "/v1/work": {} }, components: { State: { enum: ["open"] } } };
  const make = (name: string, version: string, changes: { words?: object; http?: object; example?: string } = {}) => {
    const folder = join(root, name);
    const put = (path: string, value: unknown) => {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), JSON.stringify(value));
    };
    put("package.json", { name: "client", version });
    put("words/words.json", { ...words, ...changes.words });
    put("http/openapi.public.v1.json", { ...http, ...changes.http });
    put("examples/one.json", changes.example ?? "one");
    return folder;
  };
  const released = make("released", "1.9.0");
  const check = (version: string, changes?: Parameters<typeof make>[2]) => () =>
    checkVersion(released, make("built", version, changes));

  check("1.9.0")();
  assert.throws(check("1.8.9"), /behind the released 1\.9\.0/);
  assert.throws(check("1.9.0", { example: "two" }), /changed since its release 1\.9\.0/);
  check("1.9.1", { example: "two" })();
  check("1.9.1", { words: { status: { done: "Ready in {time}" } } })();

  const additions = [
    { words: { status: { ...words.status, open: "Open" } } },
    { words: { prefixes: [...words.prefixes, { start: "b", text: "B" }] } },
    { http: { paths: { ...http.paths, "/v1/new": {} } } },
    { http: { components: { State: { enum: ["closed", "open"] } } } },
  ];
  for (const change of additions) {
    assert.throws(check("1.9.1", change), /New since the release 1\.9\.0: .*1\.10\.0/);
    check("1.10.0", change)();
  }
  for (const status of [{}, { done: "Done" }]) {
    assert.throws(check("1.10.0", { words: { status } }), /words\.status.* lost .*new major/);
    check("2.0.0", { words: { status } })();
  }
});

// The comparison is only worth something against the newest release, and nothing else may pass for "none yet".
test("the newest release is the one to compare with", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "factory-client-newest-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "package"));
  writeFileSync(join(root, "package/package.json"), "{}");
  const tarball = execFileSync("tar", ["-czf", "-", "-C", root, "package"]);
  const asked: string[] = [];
  const answer = (tags: string[], status = 200) =>
    t.mock.method(globalThis, "fetch", async (url: string) => {
      asked.push(url);
      if (url.startsWith("https://api.github.com/"))
        return Response.json(
          tags.map((tag) => ({ ref: `refs/tags/${tag}` })),
          { status },
        );
      return new Response(tarball);
    });
  const folder = join(root, "released");
  mkdirSync(folder);
  answer([]);
  assert.equal(await lastReleased(folder), undefined);
  answer([], 403);
  await assert.rejects(lastReleased(folder), /HTTP 403/);
  answer(["client-v1.10.0", "client-v1.9.0", "client-vnext"]);
  assert.equal(await lastReleased(folder), join(folder, "package"));
  assert.ok(existsSync(join(folder, "package/package.json")));
  assert.match(asked.at(-1) ?? "", /client-v1\.10\.0\/factory-client-1\.10\.0\.tgz$/);
});
