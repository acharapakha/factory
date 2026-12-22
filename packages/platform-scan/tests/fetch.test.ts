// The fetch script, run as a child process against a temporary cache: it refuses links in
// the cache and never runs a `tar` found on PATH. Uses the archive the test run already
// fetched, so these tests need no network.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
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
