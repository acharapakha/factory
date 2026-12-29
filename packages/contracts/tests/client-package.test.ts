import { afterEach, expect, mock, onTestFinished, spyOn, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import release from "../client-release.json" with { type: "json" };
import { checkVersion, lastReleased } from "../scripts/client-check.ts";

const CONTRACTS = resolve(import.meta.dirname, "..");
const CLI = join(CONTRACTS, "scripts/client-package.ts");

test("the tarball installs with working HTTP and words entries, types, and Apple inputs", () => {
  const clean = mkdtempSync(join(tmpdir(), "factory-client-test-"));
  onTestFinished(() => rmSync(clean, { recursive: true, force: true }));
  execFileSync(process.execPath, [CLI, "build", clean], { stdio: "pipe" });

  // The command itself, with this package as the last release and then with a release that differs from it.
  const check = (tarball: string) => {
    const digest = `sha256:${createHash("sha256").update(readFileSync(tarball)).digest("hex")}`;
    const assets = [{ name: `factory-client-${release.version}.tgz`, digest }];
    const releases = JSON.stringify([{ tag_name: `client-v${release.version}`, draft: false, assets }]);
    const answers = `import { readFileSync } from "node:fs";
      globalThis.fetch = async (url) => new Response(url.includes("api.github.com") ? ${JSON.stringify(releases)} : readFileSync(${JSON.stringify(tarball)}));`;
    const stand = `data:text/javascript,${encodeURIComponent(answers)}`;
    return spawnSync(process.execPath, ["--import", stand, CLI, "check"], { encoding: "utf8" });
  };
  const built = join(clean, `factory-client-${release.version}.tgz`);
  if (check(built).status !== 0) expect.unreachable();
  execFileSync("tar", ["-xzf", built, "-C", clean]);
  writeFileSync(join(clean, "package/cases/board.json"), "{}");
  execFileSync("tar", ["-czf", join(clean, "other.tgz"), "-C", clean, "package"]);
  const refused = check(join(clean, "other.tgz"));
  if (refused.status !== 1) expect.unreachable();
  expect(refused.stderr).toMatch(/changed since its release/);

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
  expect(file("http/openapi.public.v1.json")).toBe(contractFile("documents/openapi.public.v1.json"));
  expect(file("words/words.json")).toBe(contractFile("src/words/en.json"));
  const apple: { swift: string; cases: string } = JSON.parse(
    execFileSync(process.execPath, [join(CONTRACTS, "../../scripts/apple-words.ts")], { encoding: "utf8" }),
  );
  expect(file("words/Words.swift")).toBe(apple.swift);
  expect(file("cases/words.json")).toBe(apple.cases);
  expect(file("cases/board.json")).toBe(contractFile("fixtures/clients/board-cases.json"));
  for (const example of [
    "bootstrap/VersionsResponse/two-families.json",
    "commands/CommandReceipt/accepted-pending.json",
    "work/WorkList/two-items.json",
    "human-desk/ApprovalMark/basic.json",
    "settings/ProjectEffectiveSettings/settings.json",
  ]) {
    expect(file(`examples/${example}`)).toBe(contractFile(`fixtures/valid/${example}`));
  }
  expect(existsSync(join(folder, "examples/session/SessionProbeResult"))).toBe(false);
  expect(existsSync(join(folder, "http/openapi.instance.v1.json"))).toBe(false);
  if (JSON.parse(file("package.json")).dependencies !== undefined) expect.unreachable();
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

afterEach(() => {
  mock.restore();
});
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
test("the version has to fit what changed since the last release", () => {
  const root = mkdtempSync(join(tmpdir(), "factory-client-versions-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const words = { prefixes: [{ start: "a", text: "A" }], status: { done: "Done in {time}", idle: "Idle" } };
  const state = { type: "string", enum: ["open", "shut"], properties: {} };
  const http = {
    paths: { "/v1/work": {} },
    components: { State: state, One: { oneOf: [{ $ref: "A" }, { $ref: "B", deprecated: true }] } },
  };
  const components = (changes: object) => ({ http: { components: { ...http.components, ...changes } } });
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
  expect(check("1.8.9")).toThrow(/behind the released 1\.9\.0/);
  expect(check("1.9.0", { example: "two" })).toThrow(/changed since its release 1\.9\.0/);
  check("1.9.1", { example: "two" })();
  check("1.9.1", { words: { status: { ...words.status, done: "Ready in {time}" } } })();

  // Explanations and the order of a list change nothing for a client.
  const explained = { ...state, description: "The state", $comment: "Draft", examples: ["open"] };
  check("1.9.1", components({ State: explained }))();
  check("1.9.1", components({ One: { oneOf: [{ deprecated: true, $ref: "B" }, { $ref: "A" }] } }))();

  const additions = [
    { words: { status: { ...words.status, open: "Open" } } },
    { words: { prefixes: [...words.prefixes, { start: "b", text: "B" }] } },
    { http: { paths: { ...http.paths, "/v1/new": {} } } },
    components({ State: { ...state, enum: ["open", "shut", "new"] } }),
    components({ State: { ...state, enum: [null, "open"] } }),
    components({ State: { ...state, type: ["string", "null"] } }),
    components({ One: { oneOf: [{ $ref: "A" }, { $ref: "C", deprecated: true }] } }),
    // A field with the name of an explanation is a field.
    components({ State: { ...state, properties: { description: { type: "string" } } } }),
  ];
  for (const change of additions) {
    expect(check("1.9.1", change)).toThrow(/New since the release 1\.9\.0: .*1\.10\.0/);
    check("1.10.0", change)();
  }
  for (const status of [{}, null, { ...words.status, idle: null }, { ...words.status, done: "Done" }]) {
    expect(check("1.10.0", { words: { status } })).toThrow(/words\.status.* is lost .*new major/);
    check("2.0.0", { words: { status } })();
  }
});

// The comparison is only worth something against the newest release, and nothing else may pass for "none yet".
test("the newest release is the one to compare with", async () => {
  const root = mkdtempSync(join(tmpdir(), "factory-client-newest-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "package"));
  writeFileSync(join(root, "package/package.json"), "{}");
  const tarball = execFileSync("tar", ["-czf", "-", "-C", root, "package"]);
  const digest = `sha256:${createHash("sha256").update(tarball).digest("hex")}`;
  const asked: string[] = [];
  const answer = (tags: string[], status = 200) =>
    spyOn(globalThis, "fetch").mockImplementation(async (url: string) => {
      asked.push(url);
      if (url.startsWith("https://api.github.com/"))
        return Response.json(
          tags.map((tag_name) => ({
            tag_name,
            draft: tag_name === "client-v2.0.0",
            assets: [{ name: `factory-${tag_name.replace("-v", "-")}.tgz`, digest }],
          })),
          { status },
        );
      return new Response(tarball);
    });
  const folder = join(root, "released");
  mkdirSync(folder);
  answer([]);
  expect(await lastReleased(folder)).toBe(undefined);
  answer([], 403);
  await expect(lastReleased(folder, 0)).rejects.toThrow(/HTTP 403/);
  answer(["client-v2.0.0", "client-v1.10.0", "client-v1.9.0", "client-vnext", "other-v3.0.0"]);
  expect(await lastReleased(folder)).toBe(join(folder, "package"));
  if (!existsSync(join(folder, "package/package.json"))) expect.unreachable();
  expect(asked.at(-1) ?? "").toMatch(/client-v1\.10\.0\/factory-client-1\.10\.0\.tgz$/);

  // CI keeps the package. One that differs from the release is never used.
  const kept = join(root, "kept.tgz");
  process.env.CLIENT_ARCHIVE = kept;
  onTestFinished(() => delete process.env.CLIENT_ARCHIVE);
  for (const [before, downloads] of [
    [undefined, 1],
    [tarball, 0],
    ["other", 1],
  ] as const) {
    if (before) writeFileSync(kept, before);
    asked.length = 0;
    expect(await lastReleased(folder)).toBe(join(folder, "package"));
    if (asked.filter((url) => url.endsWith(".tgz")).length !== downloads) expect.unreachable();
    expect(readFileSync(kept)).toStrictEqual(tarball);
  }
  rmSync(kept);
  spyOn(globalThis, "fetch").mockImplementation(async (url: string) =>
    url.startsWith("https://api.github.com/")
      ? Response.json([
          { tag_name: "client-v1.0.0", draft: false, assets: [{ name: "factory-client-1.0.0.tgz", digest }] },
        ])
      : new Response("other"),
  );
  await expect(lastReleased(folder)).rejects.toThrow(/The checksum of factory-client-1\.0\.0\.tgz/);
  if (existsSync(kept)) expect.unreachable();
});

// One lost connection must not stop a change that has nothing to do with the client.
test("a lost connection and a refusal are tried again, a missing release is not", async () => {
  let asked = 0;
  const answers = (...answer: (() => Response)[]) => {
    asked = 0;
    spyOn(globalThis, "fetch").mockImplementation(async () => (answer[asked++] ?? answer.at(-1))?.());
  };
  const lost = (): Response => {
    throw new TypeError("fetch failed", { cause: Object.assign(new Error("secret"), { code: "ECONNRESET" }) });
  };
  answers(
    lost,
    () => new Response("", { status: 502 }),
    () => Response.json([]),
  );
  expect(await lastReleased("unused", 0)).toBe(undefined);
  if (asked !== 3) expect.unreachable();
  answers(lost);
  await expect(lastReleased("unused", 0)).rejects.toThrow(/ECONNRESET from https:\/\/api\.github\.com\//);
  expect<unknown>(asked).toBe(4);
  for (const [status, times] of [
    [403, 4],
    [429, 4],
    [404, 1],
  ] as const) {
    answers(() => new Response("", { status }));
    await expect(lastReleased("unused", 0)).rejects.toThrow(new RegExp(`HTTP ${status}`));
    expect<unknown>(asked).toBe(times);
  }
  // A broken token makes fetch quote it.
  answers(() => {
    throw new TypeError("secret is an invalid header value");
  });
  await expect(lastReleased("unused", 0)).rejects.toMatchObject({
    message: expect.stringMatching(/: TypeError from https/),
  });
  // A server that never answers is given up when the time for all requests is over.
  asked = 0;
  spyOn(globalThis, "fetch").mockImplementation((_: string, { signal }: { signal: AbortSignal }) => {
    asked++;
    return new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  });
  const alive = setTimeout(() => {}, 5000);
  await expect(lastReleased("unused", 0, 50)).rejects.toThrow(/TimeoutError from https/);
  clearTimeout(alive);
  if (asked !== 1) expect.unreachable();
});
