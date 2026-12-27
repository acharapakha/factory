// The fetch script, run as a child process against a temporary cache: it refuses links in
// the cache and never runs a `tar` found on PATH. Uses the archive the test run already
// fetched, so these tests need no network.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { GITLEAKS, gitleaksTarget } from "../src/index.ts";
import { binaryPath } from "./support/fixtures.ts";

const script = join(import.meta.dirname, "..", "scripts", "fetch-gitleaks.ts");
const target = gitleaksTarget(process.platform, process.arch);
if (target === undefined) throw new Error("no pinned gitleaks for this platform");
const pin = GITLEAKS.targets[target];
const sub = `gitleaks-${GITLEAKS.version}`;
const realArchive = join(binaryPath, "..", pin.archive);

const dir = realpathSync(mkdtempSync(join(tmpdir(), "platform-scan-fetch-")));
after(() => rmSync(dir, { recursive: true, force: true }));

function fetchInto(cache: string, path = process.env.PATH ?? "") {
  return spawnSync(process.execPath, [script], {
    env: { PATH: path, PLATFORM_SCAN_CACHE: cache },
    encoding: "utf8",
    timeout: 60_000,
  });
}

/** Starts the script with `before` run ahead of each folder it makes, and the archive in place of the network. */
async function fetchWith(cache: string, before: string) {
  const code = `
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const { mkdirSync } = fs;
    fs.mkdirSync = (path, options) => { ${before}; return mkdirSync(path, options); };
    syncBuiltinESMExports();
    globalThis.fetch = async () => new Response(fs.readFileSync(${JSON.stringify(realArchive)}));`;
  const child = spawn(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(code)}`, script], {
    env: { PATH: process.env.PATH ?? "", PLATFORM_SCAN_CACHE: cache },
    timeout: 60_000,
  });
  const [stdout, stderr, [status]] = await Promise.all([
    child.stdout.setEncoding("utf8").toArray(),
    child.stderr.setEncoding("utf8").toArray(),
    once(child, "close"),
  ]);
  return { status, stdout: stdout.join(""), stderr: stderr.join("") };
}

// Why: test files that run side by side each start the script, and in CI the cache is empty then.
test("several starts at once on an empty cache all get the same checked binary", async () => {
  const cache = join(dir, "together");
  const arrived = join(dir, "arrived");
  mkdirSync(arrived);
  // Nobody makes a folder before every start has found it missing.
  const wait = `
    const name = path.replaceAll("/", "_");
    fs.writeFileSync(${JSON.stringify(arrived)} + "/" + name + "." + process.pid, "");
    const end = Date.now() + 20_000;
    while (fs.readdirSync(${JSON.stringify(arrived)}).filter((file) => file.startsWith(name + ".")).length < 4)
      if (Date.now() > end) throw new Error("the other starts did not come");`;
  const results = await Promise.all(Array.from({ length: 4 }, () => fetchWith(cache, wait)));
  const binary = join(cache, sub, "gitleaks");
  for (const result of results) assert.deepEqual(result, { status: 0, stdout: `${binary}\n`, stderr: "" });
  assert.equal(createHash("sha256").update(readFileSync(binary)).digest("hex"), pin.binarySha256);
  assert.deepEqual(readdirSync(join(cache, sub)).sort(), ["gitleaks", pin.archive].sort());
});

test("a link or a file that takes the folder's place after the check is refused", async () => {
  const link = await fetchWith(join(dir, "late-link"), `fs.symlinkSync(${JSON.stringify(dir)}, path)`);
  assert.notEqual(link.status, 0);
  assert.match(link.stderr, /refusing a link/);
  const file = await fetchWith(join(dir, "late-file"), 'fs.writeFileSync(path, "")');
  assert.notEqual(file.status, 0);
  assert.match(file.stderr, /not a folder/);
});

test("a linked cache folder is refused", () => {
  mkdirSync(join(dir, "elsewhere"));
  symlinkSync(join(dir, "elsewhere"), join(dir, "linked-cache"));
  const result = fetchInto(join(dir, "linked-cache"));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /refusing a link/);
});

test("a linked binary in the cache is refused", () => {
  const cache = join(dir, "cache-with-link");
  mkdirSync(join(cache, sub), { recursive: true });
  symlinkSync(binaryPath, join(cache, sub, "gitleaks"));
  const result = fetchInto(cache);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /refusing a link/);
});

test("the archive is unpacked in-process: a tar on PATH is never run", () => {
  const cache = join(dir, "cache-shadowed");
  mkdirSync(join(cache, sub), { recursive: true });
  copyFileSync(realArchive, join(cache, sub, pin.archive));
  const bin = join(dir, "shadow-bin");
  const marker = join(dir, "tar-was-run");
  mkdirSync(bin);
  writeFileSync(join(bin, "tar"), `#!/bin/sh\ntouch '${marker}'\nexit 1\n`, { mode: 0o755 });
  const result = fetchInto(cache, `${bin}:${process.env.PATH ?? ""}`);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(marker), false);
  const binary = readFileSync(join(cache, sub, "gitleaks"));
  assert.equal(createHash("sha256").update(binary).digest("hex"), pin.binarySha256);
});

test("a linked ancestor of an otherwise valid cache is refused", () => {
  const parent = join(dir, "parent");
  const link = join(dir, "linked-parent");
  mkdirSync(join(parent, "cache", sub), { recursive: true });
  copyFileSync(binaryPath, join(parent, "cache", sub, "gitleaks"));
  symlinkSync(parent, link);
  const result = fetchInto(join(link, "cache"));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /refusing a link/);
});

test("a linked archive in the cache is refused", () => {
  const cache = join(dir, "linked-archive");
  mkdirSync(join(cache, sub), { recursive: true });
  copyFileSync(binaryPath, join(cache, sub, "gitleaks"));
  symlinkSync(realArchive, join(cache, sub, pin.archive));
  const result = fetchInto(cache);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /refusing a link/);
});
