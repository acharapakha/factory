// Black-box tests of the gitleaks scanner through the package entry point, with the real
// pinned binary (fetched and checksum-verified by scripts/fetch-gitleaks.ts).

import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { FACTORY_RULE_IDS, type Finding, openScanner, type Scanner } from "../src/index.ts";
import { binaryPath, NEAR_MISSES, PLACEHOLDER, PROVIDER_TOKENS } from "./support/fixtures.ts";

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

async function scanner(limits?: Parameters<typeof openScanner>[0]["limits"]): Promise<Scanner> {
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
