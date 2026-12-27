// Black-box tests of the gitleaks scanner through the package entry point, with the real
// pinned binary (fetched and checksum-verified by scripts/fetch-gitleaks.ts).

import assert from "node:assert/strict";
import { type ChildProcess, execFileSync } from "node:child_process";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import {
  chmodSync,
  closeSync,
  constants,
  copyFileSync,
  mkdtempSync,
  openSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, type TestContext, test } from "node:test";
import { types } from "node:util";
import { runInNewContext } from "node:vm";
import { FACTORY_RULE_IDS, type Finding, openScanner, type TrustedScanner } from "../src/index.ts";
import { binaryPath, NEAR_MISSES, PLACEHOLDER, PROVIDER_TOKENS } from "./support/fixtures.ts";

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

async function scanner(limits?: Parameters<typeof openScanner>[0]["limits"]): Promise<TrustedScanner> {
  const opened = await openScanner(limits === undefined ? { binaryPath } : { binaryPath, limits });
  assert.ok(opened.ok, `openScanner failed: ${JSON.stringify(opened)}`);
  return opened.value;
}

async function findings(input: string): Promise<readonly Finding[]> {
  const result = await (await scanner()).scan(text(input));
  assert.ok(result.ok, `scan failed: ${JSON.stringify(result)}`);
  return result.value;
}

describe("provider token formats", () => {
  // One negative fixture per detection class: it holds only that class's token, and only that rule fires.
  for (const [rule, token] of Object.entries(PROVIDER_TOKENS)) {
    test(`${rule} is found alone, with its location and no value`, async () => {
      const found = await findings(`line one\nkey: ${token}\n`);
      assert.deepEqual(
        found.map(({ kind, rule, startLine, endLine }) => ({ kind, rule, startLine, endLine })),
        [{ kind: "rule", rule, startLine: 2, endLine: 2 }],
      );
      // gitleaks' columns cover the match; the token starts at column 6 and ends at 5 + its length.
      const [{ startColumn, endColumn }] = found as [Finding];
      assert.ok(startColumn >= 5 && startColumn <= 7 && endColumn >= 4 + token.length && endColumn <= 6 + token.length);
      assert.ok(!JSON.stringify(found).includes(token.slice(-12)));
    });
  }

  test("every factory rule has a fixture", () => {
    for (const rule of FACTORY_RULE_IDS) assert.ok(rule in PROVIDER_TOKENS, rule);
  });

  for (const rule of FACTORY_RULE_IDS) {
    test(`a near miss of ${rule} is not found`, async () => {
      assert.deepEqual(await findings(`key: ${NEAR_MISSES[rule]}\n`), []);
    });
  }

  test("a placeholder-looking value outside the placeholder format is found", async () => {
    assert.deepEqual(
      (await findings(`key: ${NEAR_MISSES.placeholder}\n`)).map((f) => f.rule),
      ["anthropic-oauth-token"],
    );
  });

  test("a run placeholder is not found", async () => {
    assert.deepEqual(await findings(`ANTHROPIC_AUTH=${PLACEHOLDER}\n`), []);
  });

  test("a gitleaks:allow comment in the input does not hide a token", async () => {
    const found = await findings(`token ${PROVIDER_TOKENS["anthropic-oauth-token"]} # gitleaks:allow\n`);
    assert.deepEqual(
      found.map((f) => f.rule),
      ["anthropic-oauth-token"],
    );
  });

  test("same input, same findings, in the same order", async () => {
    const input = Object.values(PROVIDER_TOKENS)
      .reverse()
      .map((token, i) => `v${i}=${token}`)
      .join("\n");
    const first = await findings(input);
    assert.equal(first.length, Object.keys(PROVIDER_TOKENS).length);
    for (let run = 0; run < 3; run += 1) assert.deepEqual(await findings(input), first);
    assert.deepEqual(
      first.map((f) => f.startLine),
      [1, 2, 3, 4],
    );
  });

  test("clean input gives no findings", async () => {
    assert.deepEqual(await findings("nothing to see here\n"), []);
  });

  test("scan accepts Uint8Arrays from another realm", async () => {
    const bytes: unknown = runInNewContext("new Uint8Array([65])");
    assert.ok(types.isUint8Array(bytes));
    assert.deepEqual(await (await scanner()).scan(bytes), { ok: true, value: [] });
  });
});

describe("extractSecret", () => {
  const token = PROVIDER_TOKENS["google-oauth-refresh-token"];
  const input = `first line\nkey: ${token} after\n`;

  async function firstFinding(source: string): Promise<Finding> {
    const [finding] = await findings(source);
    assert.ok(finding);
    return finding;
  }

  // The match includes a delimiter. Only the capture belongs in the store, even after a later audited read.
  test("a saved finding delivers only the secret until the asynchronous write finishes", async () => {
    const finding = structuredClone(await firstFinding(input));
    const bytes = text(input);
    const seen: Uint8Array[] = [];
    const result = await (await scanner()).extractSecret(bytes, finding, async (secret) => {
      await Promise.resolve();
      assert.equal(secret.buffer.byteLength, secret.byteLength);
      assert.ok(Buffer.from(token).equals(secret));
      seen.push(secret);
    });
    assert.deepEqual(result, { ok: true, value: undefined });
    assert.equal(seen.length, 1);
    assert.ok(seen[0]?.every((byte) => byte === 0));
    assert.ok(Buffer.from(input).equals(bytes));
  });

  test("the temporary workspace is gone before the consumer starts", async () => {
    const finding = await firstFinding(input);
    const dir = mkdtempSync(join(tmpdir(), "platform-scan-test-"));
    const previous = process.env.TMPDIR;
    process.env.TMPDIR = dir;
    try {
      let contents: string[] | undefined;
      const result = await (await scanner()).extractSecret(text(input), finding, () => {
        contents = readdirSync(dir);
      });
      assert.ok(result.ok);
      assert.deepEqual(contents, []);
    } finally {
      if (previous === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("transferring the secret buffer fails consumption", async () => {
    const finding = await firstFinding(input);
    const result = await (await scanner()).extractSecret(text(input), finding, (secret) => {
      const moved = structuredClone(secret, { transfer: [secret.buffer] });
      moved.fill(0);
    });
    assert.deepEqual(result, { ok: false, error: { kind: "consume-failed" } });
  });

  // A store may reject with the value itself. Neither the rejection nor live bytes may escape.
  test("a rejected write clears the buffer and hides the cause", async () => {
    const finding = await firstFinding(input);
    const seen: Uint8Array[] = [];
    const result = await (await scanner()).extractSecret(text(input), finding, async (secret) => {
      seen.push(secret);
      throw secret;
    });
    assert.deepEqual(result, { ok: false, error: { kind: "consume-failed" } });
    assert.ok(seen[0]?.every((byte) => byte === 0));
  });

  // The secret store also reports failed writes as results.
  test("an unsuccessful store result cannot count as containment", async () => {
    const finding = await firstFinding(input);
    const result = await (await scanner()).extractSecret(text(input), finding, async (secret) => ({
      ok: false,
      error: secret,
    }));
    assert.deepEqual(result, { ok: false, error: { kind: "consume-failed" } });
  });

  async function refused(source: string | Uint8Array, finding: Finding): Promise<void> {
    const bytes = typeof source === "string" ? text(source) : source;
    let called = false;
    const result = await (await scanner()).extractSecret(bytes, finding, () => {
      called = true;
    });
    assert.equal(called, false);
    assert.deepEqual(result, { ok: false, error: { kind: "extraction-refused" } });
  }

  // A position alone cannot distinguish a replacement of exactly the same length.
  test("a changed input with the same rule and span is refused", async () => {
    await refused(input.replace("FAKE", "EDIT"), await firstFinding(input));
  });

  // An audited read may no longer own its bytes after transferring the buffer.
  test("missing input bytes give a refusal without throwing", async () => {
    const bytes = new TextEncoder().encode(input);
    bytes.buffer.transfer();
    await refused(bytes, await firstFinding(input));
  });

  async function delivers(source: string, finding: Finding, expected: string): Promise<void> {
    // The report has room for one of these captures and its length, never both captures.
    const trusted = await scanner({ maxReportBytes: Buffer.byteLength(expected) + 10 });
    const matches: boolean[] = [];
    const result = await trusted.extractSecret(text(source), finding, (secret) => {
      matches.push(Buffer.from(expected).equals(secret));
    });
    assert.deepEqual(result, { ok: true, value: undefined });
    assert.deepEqual(matches, [true]);
  }

  const other = token.replace("FAKE", "EDIT");
  test("two secrets on different lines each deliver only their own bytes", async () => {
    const source = `key: ${token}\nkey: ${other}\n`;
    const [first, second] = await findings(source);
    assert.ok(first && second);
    await delivers(source, first, token);
    await delivers(source, second, other);
  });

  // Both decoded matches have the coordinates of the entire base64 block.
  const encodedPair = (second: string) => Buffer.from(`key: ${token}\nkey: ${second}\n`).toString("base64");

  test("two rules at the same coordinates each deliver their own capture", async () => {
    const access = PROVIDER_TOKENS["google-oauth-access-token"];
    const source = encodedPair(access);
    const found = await findings(source);
    const refreshFinding = found.find((f) => f.rule === "google-oauth-refresh-token");
    const accessFinding = found.find((f) => f.rule === "google-oauth-access-token");
    assert.ok(refreshFinding && accessFinding);
    assert.deepEqual(refreshFinding, { ...accessFinding, rule: refreshFinding.rule });
    await delivers(source, refreshFinding, token);
    await delivers(source, accessFinding, access);
  });

  test("different captures for the same rule and coordinates are refused", async () => {
    const source = encodedPair(other);
    await refused(source, await firstFinding(source));
  });

  test("identical captures for the same rule and coordinates are delivered once", async () => {
    const source = encodedPair(token);
    await delivers(source, await firstFinding(source), token);
  });

  test("a multiline capture preserves embedded newlines and multibyte text", async () => {
    const label = ["RSA", "PRIVATE", "KEY"].join(" ");
    const capture = `-----BEGIN ${label}-----\n${"FAKE".repeat(45)}\né\n${"FAKE".repeat(45)}\n-----END ${label}-----`;
    const source = `${capture}\n`;
    await delivers(source, await firstFinding(source), capture);
  });

  // A nearby match does not establish the reported location.
  test("no match at the requested location is refused", async () => {
    const finding = await firstFinding(input);
    await refused(input, { ...finding, endColumn: finding.endColumn + 1 });
  });

  // A rule at the same coordinates cannot stand in for the one that raised the finding.
  test("a different rule is refused", async () => {
    await refused(input, { ...(await firstFinding(input)), rule: "jwt" });
  });

  // The caller can reuse a mutable finding while the engine is running.
  test("changing a mismatched finding during extraction cannot authorize it", async () => {
    const original = await firstFinding(input);
    const changed = { ...original, startColumn: original.startColumn + 1 };
    let called = false;
    const pending = (await scanner()).extractSecret(text(input), changed, () => {
      called = true;
    });
    changed.startColumn = original.startColumn;
    assert.equal((await pending).ok, false);
    assert.equal(called, false);
  });

  // A change in the scanning rules can leave this particular match unchanged.
  test("a finding from another scan configuration is refused", async () => {
    const result = await (await scanner({ maxDecodeDepth: 1 })).scan(text(input));
    assert.ok(result.ok);
    const [finding] = result.value;
    assert.ok(finding);
    await refused(input, finding);
  });
});

describe("bounds", () => {
  test("input over the limit is refused before the engine runs", async () => {
    const result = await (await scanner({ maxInputBytes: 16 })).scan(text("x".repeat(17)));
    assert.deepEqual(result, { ok: false, error: { kind: "input-too-large", size: 17, limit: 16 } });
  });

  test("a scan past its time limit is killed and fails", async () => {
    const result = await (await scanner({ timeoutMs: 1 })).scan(text("x\n".repeat(1000)));
    assert.deepEqual(result, { ok: false, error: { kind: "timeout", limitMs: 1 } });
  });

  test("a report over its limit fails without the report", async () => {
    const input = Array.from({ length: 50 }, () => PROVIDER_TOKENS["google-oauth-access-token"]).join("\n");
    const result = await (await scanner({ maxReportBytes: 64 })).scan(text(input));
    assert.deepEqual(result, { ok: false, error: { kind: "report-too-large", limit: 64 } });
  });

  const wrap = (inner: string): string => Buffer.from(`data=${inner}\n`).toString("base64");
  const token = PROVIDER_TOKENS["anthropic-oauth-token"];

  test("UTF-8 text next to an encoded token still counts towards the depth limit", async () => {
    const input = encodeURIComponent("é".repeat(20) + wrap(token));
    const result = await (await scanner({ maxDecodeDepth: 1 })).scan(text(input));
    assert.deepEqual(result, { ok: false, error: { kind: "decode-depth-exceeded", limit: 1 } });
  });

  test("only printable UTF-8 bytes count towards the 90% threshold", async () => {
    const engine = await scanner({ maxDecodeDepth: 0 });
    const nineBytes = encodeURIComponent("é字🌍");
    assert.deepEqual(await engine.scan(text(`${nineBytes}%FF`)), {
      ok: false,
      error: { kind: "decode-depth-exceeded", limit: 0 },
    });
    // Each run falls below the threshold with controls, malformed or incomplete sequences.
    const binary = [
      "%FF%FF",
      "%00%00",
      "%C2%80",
      "%C0%AF",
      "%E0%80%80",
      "%ED%A0%80",
      "%F4%90%80%80",
      "%F0%80%80%80",
      "%F0%9F",
      "%F0%9F%8C",
      "%C2%C2",
    ];
    const input = binary.map((suffix) => nineBytes + suffix).join(" ");
    assert.deepEqual(await engine.scan(text(input)), { ok: true, value: [] });
  });

  test("a secret one layer past maxDecodeDepth fails the scan instead of passing clean", async () => {
    const atDepth = async (maxDecodeDepth: number, input: string) =>
      (await scanner({ maxDecodeDepth })).scan(text(`blob: ${input}\n`));
    assert.deepEqual(await atDepth(0, wrap(token)), {
      ok: false,
      error: { kind: "decode-depth-exceeded", limit: 0 },
    });
    assert.deepEqual(await atDepth(1, wrap(wrap(token))), {
      ok: false,
      error: { kind: "decode-depth-exceeded", limit: 1 },
    });
    assert.deepEqual(await atDepth(2, `${"A".repeat(80)}\n${wrap(wrap(wrap(token)))}`), {
      ok: false,
      error: { kind: "decode-depth-exceeded", limit: 2 },
    });
    const within = await atDepth(1, wrap(token));
    assert.ok(within.ok);
    assert.deepEqual(
      within.value.map((f) => f.rule),
      ["anthropic-oauth-token"],
    );
  });

  test("a limit above its ceiling is refused", async () => {
    const opened = await openScanner({ binaryPath, limits: { maxInputBytes: 2 ** 40 } });
    assert.deepEqual(opened, { ok: false, error: { kind: "limit-out-of-range", limit: "maxInputBytes" } });
  });
});

describe("the binary", () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "platform-scan-test-")));
  after(() => rmSync(dir, { recursive: true, force: true }));

  test("a link to the real binary is refused", async () => {
    const link = join(dir, "link");
    symlinkSync(binaryPath, link);
    assert.deepEqual(await openScanner({ binaryPath: link }), { ok: false, error: { kind: "binary-is-link" } });
  });

  test("a binary under a linked folder is refused", async () => {
    const linked = join(dir, "linked");
    symlinkSync(join(binaryPath, ".."), linked);
    assert.deepEqual(await openScanner({ binaryPath: join(linked, "gitleaks") }), {
      ok: false,
      error: { kind: "binary-is-link" },
    });
  });

  test("a file with another checksum is refused", async () => {
    const other = join(dir, "other");
    writeFileSync(other, "#!/bin/sh\necho []\n", { mode: 0o755 });
    assert.deepEqual(await openScanner({ binaryPath: other }), {
      ok: false,
      error: { kind: "binary-checksum-mismatch" },
    });
  });

  test("a relative path is refused", async () => {
    assert.deepEqual(await openScanner({ binaryPath: "gitleaks" }), {
      ok: false,
      error: { kind: "binary-path-not-absolute" },
    });
  });

  test("replacing the binary after opening changes nothing: the verified bytes run", async () => {
    const copy = join(dir, "copy");
    copyFileSync(binaryPath, copy);
    const opened = await openScanner({ binaryPath: copy });
    assert.ok(opened.ok);
    // A stand-in that would report nothing, put where the verified binary was.
    rmSync(copy);
    writeFileSync(copy, "#!/bin/sh\ncat > /dev/null\necho '[]'\n", { mode: 0o755 });
    const result = await opened.value.scan(text(`key: ${PROVIDER_TOKENS.jwt}\n`));
    assert.ok(result.ok);
    assert.deepEqual(
      result.value.map((f) => f.rule),
      ["jwt"],
    );
  });
});

// Why: cancellation has to stop the real engine, even after it started.
test("aborting a scan kills the running scanner", async (t) => {
  const controller = new AbortController();
  const observe = (event: unknown) => {
    const child = (event as { process: ChildProcess }).process;
    child.once("spawn", () => controller.abort());
  };
  subscribe("child_process", observe);
  t.after(() => unsubscribe("child_process", observe));
  const result = await (await scanner()).scan(text("plain"), controller.signal);
  assert.ok(!result.ok && result.error.kind === "aborted");
});

function observeExecutables(t: TestContext): string[] {
  const paths: string[] = [];
  const observe = (event: unknown) => {
    const child = (event as { process: ChildProcess }).process;
    child.once("spawn", () => paths.push(child.spawnfile));
  };
  subscribe("child_process", observe);
  t.after(() => unsubscribe("child_process", observe));
  return paths;
}

// Why: a private executable can be reused only while its bytes still match the pin.
test("scans reuse one program and refuse a changed copy", async (t) => {
  const paths = observeExecutables(t);
  const trusted = await scanner();
  await Promise.all([trusted.scan(text("a")), (await scanner()).scan(text("b"))]);
  const [file] = paths;
  assert.ok(file);
  assert.deepEqual(paths, [file, file]);
  assert.notEqual(file, binaryPath);
  chmodSync(file, 0o700);
  writeFileSync(file, "changed");
  try {
    assert.deepEqual(await trusted.scan(text("c")), { ok: false, error: { kind: "binary-checksum-mismatch" } });
    assert.equal(paths.length, 2);
  } finally {
    copyFileSync(binaryPath, file);
    chmodSync(file, 0o500);
  }
});

test("a scan replaces a missing executable with a verified copy in a read-only folder", async (t) => {
  const paths = observeExecutables(t);
  const trusted = await scanner();
  const input = text(PROVIDER_TOKENS.jwt);
  const first = await trusted.scan(input);
  assert.ok(first.ok && first.value.some((f) => f.rule === "jwt"));
  const [file] = paths;
  assert.ok(file);
  chmodSync(dirname(file), 0o700);
  rmSync(file);
  assert.deepEqual(await trusted.scan(input), first);
  const replacement = paths[1];
  assert.ok(replacement && replacement !== file);
  assert.equal(statSync(dirname(replacement)).mode & 0o777, 0o500);
});

test("a scan refuses a pipe in place of its executable without waiting for a writer", async (t) => {
  const paths = observeExecutables(t);
  const trusted = await scanner();
  assert.ok((await trusted.scan(text("plain"))).ok);
  const [file] = paths;
  assert.ok(file);
  const folder = dirname(file);
  const mode = statSync(folder).mode & 0o777;
  chmodSync(folder, 0o700);
  rmSync(file);
  execFileSync("mkfifo", [file]);
  // Release a blocking open so a regression fails the assertion and leaves no thread behind.
  let pipe: number | undefined;
  const release = setTimeout(() => {
    pipe = openSync(file, constants.O_RDWR | constants.O_NONBLOCK);
  }, 1000);
  try {
    assert.deepEqual(await trusted.scan(text("plain")), { ok: false, error: { kind: "binary-not-file" } });
    assert.equal(pipe, undefined);
  } finally {
    clearTimeout(release);
    if (pipe !== undefined) closeSync(pipe);
    rmSync(file);
    copyFileSync(binaryPath, file);
    chmodSync(file, 0o500);
    chmodSync(folder, mode);
  }
});
