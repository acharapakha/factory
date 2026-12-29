import { afterAll, afterEach, describe, expect, it, jest } from "bun:test";
import { EventEmitter } from "node:events";
import {
  chmodSync,
  copyFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { types } from "node:util";
import { runInNewContext } from "node:vm";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { FACTORY_RULE_IDS, type Finding, openScanner, type TrustedScanner } from "@acharapakha/factory-platform/scan";
import { runEngine } from "@acharapakha/factory-platform/scan/engine";
import { binaryPath, PROVIDER_TOKENS } from "./support/fixtures.ts";

const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const refresh = PROVIDER_TOKENS["google-oauth-refresh-token"];
const access = PROVIDER_TOKENS["google-oauth-access-token"];
const anthropic = PROVIDER_TOKENS["anthropic-oauth-token"];
const jwt = PROVIDER_TOKENS.jwt;

type Start = NonNullable<Parameters<typeof runEngine>[1]>;
const reportEngine =
  (paths: string[] = [], started?: () => void, killed?: () => void): Start =>
  (run) => {
    paths.push(run.executable);
    const lifecycle = new EventEmitter();
    const stdout = new PassThrough();
    const stdin = new PassThrough();
    stdin.resume();
    const source = Buffer.from(run.input).toString();
    const rows = [
      { token: refresh, rule: "google-oauth-refresh-token", line: 2 },
      { token: jwt, rule: "jwt", line: 1 },
      { token: access, rule: "google-oauth-access-token", line: 1 },
      { token: anthropic, rule: "anthropic-oauth-token", line: 1 },
    ];
    const matched = rows.find(
      ({ token }) => source.includes(token) || source.includes(Buffer.from(`data=${token}\n`).toString("base64")),
    );
    stdin.once("finish", () => {
      if (started) {
        started();
        return;
      }
      const templateArg = run.args.find((arg) => arg.startsWith("--report-template="));
      let report = "[]";
      if (matched) {
        const row = {
          RuleID: matched.rule,
          StartLine: matched.line,
          EndLine: matched.line,
          StartColumn: 6,
          EndColumn: 5 + matched.token.length,
        };
        if (templateArg) {
          const template = readFileSync(templateArg.slice("--report-template=".length), "utf8");
          const selected = Object.entries(row).every(([key, value]) =>
            template.includes(`(eq .${key} ${JSON.stringify(value)})`),
          );
          report = selected ? `${Buffer.byteLength(matched.token)}\n${matched.token}` : "";
        } else {
          report = JSON.stringify([row]);
        }
      }
      stdout.write(Buffer.from(report));
      lifecycle.emit("close", 0, null);
    });
    return {
      stdin,
      stdout,
      on: lifecycle.on.bind(lifecycle),
      kill() {
        killed?.();
        lifecycle.emit("close", null, "SIGKILL");
      },
    };
  };
const engine =
  (start = reportEngine()): typeof runEngine =>
  (run) =>
    runEngine(run, start);

async function scanner(limits?: Parameters<typeof openScanner>[0]["limits"], start?: Start): Promise<TrustedScanner> {
  const opened = await openScanner(
    { binaryPath, ...(limits && { limits }) },
    {
      executable: async () => ok("/engine"),
      run: engine(start),
    },
  );
  if (!opened.ok) expect.unreachable(`openScanner failed: ${JSON.stringify(opened)}`);
  return opened.value;
}

async function findings(input: string): Promise<readonly Finding[]> {
  const result = await (await scanner()).scan(text(input));
  if (!result.ok) expect.unreachable(`scan failed: ${JSON.stringify(result)}`);
  return result.value;
}

describe("scan", () => {
  afterEach(() => jest.useRealTimers());

  describe("provider token formats", () => {
    it("every factory rule has a fixture", () => {
      for (const rule of FACTORY_RULE_IDS) if (!(rule in PROVIDER_TOKENS)) expect.unreachable(rule);
    });

    it("scan accepts Uint8Arrays from another realm", async () => {
      const bytes: unknown = runInNewContext("new Uint8Array([65])");
      if (!types.isUint8Array(bytes)) expect.unreachable();
      expect(await (await scanner()).scan(bytes)).toStrictEqual({ ok: true, value: [] });
    });
  });

  describe("extractSecret", () => {
    const token = refresh;
    const input = `first line\nkey: ${token} after\n`;

    async function firstFinding(source: string): Promise<Finding> {
      const [finding] = await findings(source);
      if (!finding) expect.unreachable();
      return finding;
    }

    async function refused(source: string | Uint8Array, finding: Finding): Promise<void> {
      const bytes = typeof source === "string" ? text(source) : source;
      let called = false;
      const result = await (await scanner()).extractSecret(bytes, finding, () => {
        called = true;
      });
      if (called !== false) expect.unreachable();
      expect(result).toStrictEqual({ ok: false, error: { kind: "extraction-refused" } });
    }

    it("a saved finding delivers only the secret until the asynchronous write finishes", async () => {
      const finding = structuredClone(await firstFinding(input));
      const bytes = text(input);
      const seen: Uint8Array[] = [];
      const result = await (await scanner()).extractSecret(bytes, finding, async (secret) => {
        await Promise.resolve();
        expect(secret.buffer.byteLength).toBe(secret.byteLength);
        if (!Buffer.from(token).equals(secret)) expect.unreachable();
        seen.push(secret);
      });
      expect(result).toStrictEqual({ ok: true, value: undefined });
      if (seen.length !== 1) expect.unreachable();
      if (!seen[0]?.every((byte) => byte === 0)) expect.unreachable();
      if (!Buffer.from(input).equals(bytes)) expect.unreachable();
    });

    it("the temporary workspace is gone before the consumer starts", async () => {
      const finding = await firstFinding(input);
      const dir = mkdtempSync(join(tmpdir(), "platform-scan-test-"));
      const previous = process.env.TMPDIR;
      process.env.TMPDIR = dir;
      try {
        let contents: string[] | undefined;
        const result = await (await scanner()).extractSecret(text(input), finding, () => {
          contents = readdirSync(dir);
        });
        if (!result.ok) expect.unreachable();
        expect(contents).toStrictEqual([]);
      } finally {
        if (previous === undefined) delete process.env.TMPDIR;
        else process.env.TMPDIR = previous;
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it("transferring the secret buffer fails consumption", async () => {
      const finding = await firstFinding(input);
      const result = await (await scanner()).extractSecret(text(input), finding, (secret) => {
        const moved = structuredClone(secret, { transfer: [secret.buffer] });
        moved.fill(0);
      });
      expect(result).toStrictEqual({ ok: false, error: { kind: "consume-failed" } });
    });

    it("a rejected write clears the buffer and hides the cause", async () => {
      const finding = await firstFinding(input);
      const seen: Uint8Array[] = [];
      const result = await (await scanner()).extractSecret(text(input), finding, async (secret) => {
        seen.push(secret);
        throw secret;
      });
      expect(result).toStrictEqual({ ok: false, error: { kind: "consume-failed" } });
      if (!seen[0]?.every((byte) => byte === 0)) expect.unreachable();
    });

    it("an unsuccessful store result cannot count as containment", async () => {
      const finding = await firstFinding(input);
      const result = await (await scanner()).extractSecret(text(input), finding, async (secret) => ({
        ok: false,
        error: secret,
      }));
      expect(result).toStrictEqual({ ok: false, error: { kind: "consume-failed" } });
    });

    it("a changed input with the same rule and span is refused", async () => {
      await refused(input.replace("FAKE", "EDIT"), await firstFinding(input));
    });

    it("missing input bytes give a refusal without throwing", async () => {
      const bytes = new TextEncoder().encode(input);
      bytes.buffer.transfer();
      await refused(bytes, await firstFinding(input));
    });

    // A nearby match does not establish the reported location.
    it("no match at the requested location is refused", async () => {
      const finding = await firstFinding(input);
      await refused(input, { ...finding, endColumn: finding.endColumn + 1 });
    });

    // A rule at the same coordinates cannot stand in for the one that raised the finding.
    it("a different rule is refused", async () => {
      await refused(input, { ...(await firstFinding(input)), rule: "jwt" });
    });

    it("changing a mismatched finding during extraction cannot authorize it", async () => {
      const original = await firstFinding(input);
      const changed = { ...original, startColumn: original.startColumn + 1 };
      let called = false;
      const pending = (await scanner()).extractSecret(text(input), changed, () => {
        called = true;
      });
      changed.startColumn = original.startColumn;
      if ((await pending).ok !== false) expect.unreachable();
      if (called !== false) expect.unreachable();
    });

    it("a finding from another scan configuration is refused", async () => {
      const result = await (await scanner({ maxDecodeDepth: 1 })).scan(text(input));
      if (!result.ok) expect.unreachable();
      const [finding] = result.value;
      if (!finding) expect.unreachable();
      await refused(input, finding);
    });
  });

  describe("bounds", () => {
    const wrap = (inner: string): string => Buffer.from(`data=${inner}\n`).toString("base64");
    const token = anthropic;

    it("input over the limit is refused before the engine runs", async () => {
      const result = await (await scanner({ maxInputBytes: 16 })).scan(text("x".repeat(17)));
      expect(result).toStrictEqual({ ok: false, error: { kind: "input-too-large", size: 17, limit: 16 } });
    });

    it("a scan past its time limit is killed and fails", async () => {
      jest.useFakeTimers();
      const started = Promise.withResolvers<void>();
      let kills = 0;
      const trusted = await scanner(
        { timeoutMs: 1 },
        reportEngine([], started.resolve, () => kills++),
      );
      const pending = trusted.scan(text("x\n".repeat(1000)));
      await started.promise;
      jest.advanceTimersByTime(1);
      expect(await pending).toStrictEqual({ ok: false, error: { kind: "timeout", limitMs: 1 } });
      expect(kills).toBe(1);
    });

    it("a report over its limit fails without the report", async () => {
      const input = Array.from({ length: 50 }, () => PROVIDER_TOKENS["google-oauth-access-token"]).join("\n");
      const result = await (await scanner({ maxReportBytes: 64 })).scan(text(input));
      expect(result).toStrictEqual({ ok: false, error: { kind: "report-too-large", limit: 64 } });
    });

    it("UTF-8 text next to an encoded token still counts towards the depth limit", async () => {
      const input = encodeURIComponent("é".repeat(20) + wrap(token));
      const result = await (await scanner({ maxDecodeDepth: 1 })).scan(text(input));
      expect(result).toStrictEqual({ ok: false, error: { kind: "decode-depth-exceeded", limit: 1 } });
    });

    it("only printable UTF-8 bytes count towards the 90% threshold", async () => {
      const engine = await scanner({ maxDecodeDepth: 0 });
      const nineBytes = encodeURIComponent("é字🌍");
      expect(await engine.scan(text(`${nineBytes}%FF`))).toStrictEqual({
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
      expect(await engine.scan(text(input))).toStrictEqual({ ok: true, value: [] });
    });

    it("a secret one layer past maxDecodeDepth fails the scan instead of passing clean", async () => {
      const atDepth = async (maxDecodeDepth: number, input: string) =>
        (await scanner({ maxDecodeDepth })).scan(text(`blob: ${input}\n`));
      expect(await atDepth(0, wrap(token))).toStrictEqual({
        ok: false,
        error: { kind: "decode-depth-exceeded", limit: 0 },
      });
      expect(await atDepth(1, wrap(wrap(token)))).toStrictEqual({
        ok: false,
        error: { kind: "decode-depth-exceeded", limit: 1 },
      });
      expect(await atDepth(2, `${"A".repeat(80)}\n${wrap(wrap(wrap(token)))}`)).toStrictEqual({
        ok: false,
        error: { kind: "decode-depth-exceeded", limit: 2 },
      });
      const within = await atDepth(1, wrap(token));
      if (!within.ok) expect.unreachable();
      expect(within.value.map((f) => f.rule)).toStrictEqual(["anthropic-oauth-token"]);
    });

    it("a limit above its ceiling is refused", async () => {
      const opened = await openScanner({ binaryPath, limits: { maxInputBytes: 2 ** 40 } });
      expect(opened).toStrictEqual({ ok: false, error: { kind: "limit-out-of-range", limit: "maxInputBytes" } });
    });
  });

  describe("the binary", () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "platform-scan-test-")));
    afterAll(() => rmSync(dir, { recursive: true, force: true }));

    it("a link to the real binary is refused", async () => {
      const link = join(dir, "link");
      symlinkSync(binaryPath, link);
      expect(await openScanner({ binaryPath: link })).toStrictEqual({ ok: false, error: { kind: "binary-is-link" } });
    });

    it("a binary under a linked folder is refused", async () => {
      const linked = join(dir, "linked");
      symlinkSync(join(binaryPath, ".."), linked);
      expect(await openScanner({ binaryPath: join(linked, "gitleaks") })).toStrictEqual({
        ok: false,
        error: { kind: "binary-is-link" },
      });
    });

    it("a file with another checksum is refused", async () => {
      const other = join(dir, "other");
      writeFileSync(other, "unverified file", { mode: 0o755 });
      expect(await openScanner({ binaryPath: other })).toStrictEqual({
        ok: false,
        error: { kind: "binary-checksum-mismatch" },
      });
    });

    it("a relative path is refused", async () => {
      expect(await openScanner({ binaryPath: "gitleaks" })).toStrictEqual({
        ok: false,
        error: { kind: "binary-path-not-absolute" },
      });
    });

    it("replacing the binary after opening changes nothing: the verified bytes run", async () => {
      const copy = join(dir, "copy");
      copyFileSync(binaryPath, copy);
      const opened = await openScanner({ binaryPath: copy }, undefined, async (run) => {
        expect(realpathSync(run.executable)).not.toBe(copy);
        expect(readFileSync(run.executable)).toStrictEqual(readFileSync(binaryPath));
        return engine()(run);
      });
      if (!opened.ok) expect.unreachable();
      // A stand-in that would report nothing, put where the verified binary was.
      rmSync(copy);
      writeFileSync(copy, "replacement", { mode: 0o755 });
      const result = await opened.value.scan(text(`key: ${PROVIDER_TOKENS.jwt}\n`));
      if (!result.ok) expect.unreachable();
      expect(result.value.map((f) => f.rule)).toStrictEqual(["jwt"]);
    });
  });

  it("aborting a scan kills the running scanner", async () => {
    const controller = new AbortController();
    let kills = 0;
    const trusted = await scanner(
      undefined,
      reportEngine(
        [],
        () => controller.abort(),
        () => kills++,
      ),
    );
    const result = await trusted.scan(text("plain"), controller.signal);
    expect(result).toStrictEqual({ ok: false, error: { kind: "aborted" } });
    expect(kills).toBe(1);
  });

  it("scans reuse one program and refuse a changed copy", async () => {
    const paths: string[] = [];
    const run = engine(reportEngine(paths));
    const opened = await openScanner({ binaryPath }, undefined, run);
    if (!opened.ok) expect.unreachable();
    const trusted = opened.value;
    const openSecond = async () => {
      const second = await openScanner({ binaryPath }, undefined, run);
      if (!second.ok) expect.unreachable();
      return second.value;
    };
    await Promise.all([trusted.scan(text("a")), (await openSecond()).scan(text("b"))]);
    const [file] = paths;
    if (!file) expect.unreachable();
    expect(paths).toStrictEqual([file, file]);
    expect(file).not.toBe(binaryPath);
    chmodSync(file, 0o700);
    writeFileSync(file, "changed");
    try {
      expect(await trusted.scan(text("c"))).toStrictEqual({ ok: false, error: { kind: "binary-checksum-mismatch" } });
      if (paths.length !== 2) expect.unreachable();
    } finally {
      copyFileSync(binaryPath, file);
      chmodSync(file, 0o500);
    }
  });

  it("a scan replaces a missing executable with a verified copy in a read-only folder", async () => {
    const paths: string[] = [];
    const run = engine(reportEngine(paths));
    const opened = await openScanner({ binaryPath }, undefined, run);
    if (!opened.ok) expect.unreachable();
    const trusted = opened.value;
    const input = text(PROVIDER_TOKENS.jwt);
    const first = await trusted.scan(input);
    if (!(first.ok && first.value.some((f) => f.rule === "jwt"))) expect.unreachable();
    const [file] = paths;
    if (!file) expect.unreachable();
    chmodSync(dirname(file), 0o700);
    rmSync(file);
    expect(await trusted.scan(input)).toStrictEqual(first);
    const replacement = paths[1];
    if (!(replacement && replacement !== file)) expect.unreachable();
    if ((statSync(dirname(replacement)).mode & 0o777) !== 0o500) expect.unreachable();
  });
});
