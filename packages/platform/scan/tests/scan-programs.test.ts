import { dlopen, suffix } from "bun:ffi";
import { describe, expect, it } from "bun:test";
import { chmodSync, copyFileSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { type Call, standInFor } from "@acharapakha/factory-testkit-processes";
import { FACTORY_RULE_IDS, type Finding, openScanner, type TrustedScanner } from "../src/index.ts";
import { binaryPath, NEAR_MISSES, PLACEHOLDER, PROVIDER_TOKENS } from "./support/fixtures.ts";

const text = (value: string): Uint8Array => new TextEncoder().encode(value);

function captures(input: string, config: string) {
  const sources = [...config.matchAll(/id = "([^"]+)"[\s\S]*?regex = '''([^\n]+)'''/g)];
  const allowlist = config.match(/regexes = \['''([^\n]+)'''\]/)?.[1];
  if (!allowlist) throw new Error("Missing placeholder allowlist");
  const placeholder = new RegExp(allowlist);
  const rules = sources.map(([, rule, pattern]) => ({ rule, pattern: new RegExp(pattern ?? "", "g") }));
  expect(config).toContain("useDefault = true");
  rules.push(
    { rule: "jwt", pattern: /\b(eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g },
    { rule: "private-key", pattern: /(-----BEGIN RSA PRIVATE KEY-----[\s\S]+?-----END RSA PRIVATE KEY-----)/g },
  );
  const encoded = /^[A-Za-z0-9+/]+={0,2}$/.test(input);
  const source = encoded ? Buffer.from(input, "base64").toString() : input;
  const position = (offset: number) => {
    const prefix = source.slice(0, offset);
    return { line: prefix.split("\n").length, column: offset - prefix.lastIndexOf("\n") };
  };
  return rules.flatMap(({ rule, pattern }) =>
    Array.from(source.matchAll(pattern)).flatMap((match) => {
      const secret = match[1];
      if (!secret || (rule === "anthropic-oauth-token" && placeholder.test(secret))) return [];
      const offset = match.index + match[0].indexOf(secret);
      const start = position(offset);
      const end = position(offset + secret.length - 1);
      return [
        {
          secret,
          row: {
            RuleID: rule,
            StartLine: encoded ? 1 : start.line,
            StartColumn: encoded ? 1 : start.column,
            EndLine: encoded ? 1 : end.line,
            EndColumn: encoded ? input.length : end.column,
          },
        },
      ];
    }),
  );
}

const executables: string[] = [];
function gitleaks({ program, args, env, input }: Call) {
  executables.push(program);
  expect(args[0]).toBe("stdin");
  expect(args).toContain("--report-path=-");
  expect(args).toContain("--ignore-gitleaks-allow");
  expect(args).toContain("--exit-code=0");
  expect(args).toContain("--max-decode-depth=2");
  expect(args).toContain("--max-archive-depth=0");
  const matches = captures(input, env.GITLEAKS_CONFIG_TOML ?? "");
  if (args.includes("--report-format=json")) {
    expect(args).toContain("--redact=100");
    return { stdout: JSON.stringify(matches.map(({ row }) => ({ ...row, Secret: "REDACTED" })).reverse()) };
  }
  expect(args).toContain("--report-format=template");
  expect(args).toContain("--redact=0");
  const templatePath = args.find((arg) => arg.startsWith("--report-template="))?.slice("--report-template=".length);
  if (!templatePath) throw new Error("Missing extraction template");
  const template = readFileSync(templatePath, "utf8");
  expect(template).toContain("if or (not .Secret) (and $capture (ne $capture .Secret))");
  expect(template).toContain('$capture = "" -}}\n          {{- break');
  expect(template).toContain("$capture = .Secret");
  expect(template).toContain("{{len $capture}}\n{{$capture}}");
  const selected = matches
    .filter(({ row }) =>
      Object.entries(row).every(([key, value]) => template.includes(`(eq .${key} ${JSON.stringify(value)})`)),
    )
    .map(({ secret }) => secret);
  const [secret] = selected;
  return {
    stdout: secret && selected.every((value) => value === secret) ? `${Buffer.byteLength(secret)}\n${secret}` : "",
  };
}

standInFor({ gitleaks });

async function scanner(limits?: Parameters<typeof openScanner>[0]["limits"]): Promise<TrustedScanner> {
  const opened = await openScanner(limits === undefined ? { binaryPath } : { binaryPath, limits });
  if (!opened.ok) expect.unreachable(`openScanner failed: ${JSON.stringify(opened)}`);
  return opened.value;
}

async function findings(input: string): Promise<readonly Finding[]> {
  const result = await (await scanner()).scan(text(input));
  if (!result.ok) expect.unreachable(`scan failed: ${JSON.stringify(result)}`);
  return result.value;
}

describe("scan programs", () => {
  describe("provider token formats", () => {
    // One negative fixture per detection class: it holds only that class's token, and only that rule fires.
    for (const [rule, token] of Object.entries(PROVIDER_TOKENS)) {
      it(`${rule} is found alone, with its location and no value`, async () => {
        const found = await findings(`line one\nkey: ${token}\n`);
        expect(found.map(({ kind, rule, startLine, endLine }) => ({ kind, rule, startLine, endLine }))).toStrictEqual([
          { kind: "rule", rule, startLine: 2, endLine: 2 },
        ]);
        // gitleaks' columns cover the match; the token starts at column 6 and ends at 5 + its length.
        const [{ startColumn, endColumn }] = found as [Finding];
        if (!(startColumn >= 5 && startColumn <= 7 && endColumn >= 4 + token.length && endColumn <= 6 + token.length))
          expect.unreachable();
        if (JSON.stringify(found).includes(token.slice(-12))) expect.unreachable();
      });
    }

    for (const rule of FACTORY_RULE_IDS) {
      it(`a near miss of ${rule} is not found`, async () => {
        expect(await findings(`key: ${NEAR_MISSES[rule]}\n`)).toStrictEqual([]);
      });
    }

    it("a placeholder-looking value outside the placeholder format is found", async () => {
      expect((await findings(`key: ${NEAR_MISSES.placeholder}\n`)).map((f) => f.rule)).toStrictEqual([
        "anthropic-oauth-token",
      ]);
    });

    it("a run placeholder is not found", async () => {
      expect(await findings(`ANTHROPIC_AUTH=${PLACEHOLDER}\n`)).toStrictEqual([]);
    });

    it("a gitleaks:allow comment in the input does not hide a token", async () => {
      const found = await findings(`token ${PROVIDER_TOKENS["anthropic-oauth-token"]} # gitleaks:allow\n`);
      expect(found.map((f) => f.rule)).toStrictEqual(["anthropic-oauth-token"]);
    });

    it("same input, same findings, in the same order", async () => {
      const input = Object.values(PROVIDER_TOKENS)
        .reverse()
        .map((token, i) => `v${i}=${token}`)
        .join("\n");
      const first = await findings(input);
      expect(first.length).toBe(Object.keys(PROVIDER_TOKENS).length);
      for (let run = 0; run < 3; run += 1) expect(await findings(input)).toStrictEqual(first);
      expect(first.map((f) => f.startLine)).toStrictEqual([1, 2, 3, 4]);
    });

    it("clean input gives no findings", async () => {
      expect(await findings("nothing to see here\n")).toStrictEqual([]);
    });
  });

  describe("extractSecret", () => {
    const token = PROVIDER_TOKENS["google-oauth-refresh-token"];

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
    async function delivers(source: string, finding: Finding, expected: string): Promise<void> {
      // The report has room for one of these captures and its length, never both captures.
      const trusted = await scanner({ maxReportBytes: Buffer.byteLength(expected) + 10 });
      const matches: boolean[] = [];
      const result = await trusted.extractSecret(text(source), finding, (secret) => {
        matches.push(Buffer.from(expected).equals(secret));
      });
      expect(result).toStrictEqual({ ok: true, value: undefined });
      expect(matches).toStrictEqual([true]);
    }

    const other = token.replace("FAKE", "EDIT");
    it("two secrets on different lines each deliver only their own bytes", async () => {
      const source = `key: ${token}\nkey: ${other}\n`;
      const [first, second] = await findings(source);
      if (!(first && second)) expect.unreachable();
      await delivers(source, first, token);
      await delivers(source, second, other);
    });

    // Both decoded matches have the coordinates of the entire base64 block.
    const encodedPair = (second: string) => Buffer.from(`key: ${token}\nkey: ${second}\n`).toString("base64");

    it("two rules at the same coordinates each deliver their own capture", async () => {
      const access = PROVIDER_TOKENS["google-oauth-access-token"];
      const source = encodedPair(access);
      const found = await findings(source);
      const refreshFinding = found.find((f) => f.rule === "google-oauth-refresh-token");
      const accessFinding = found.find((f) => f.rule === "google-oauth-access-token");
      if (!(refreshFinding && accessFinding)) expect.unreachable();
      expect(refreshFinding).toStrictEqual({ ...accessFinding, rule: refreshFinding.rule });
      await delivers(source, refreshFinding, token);
      await delivers(source, accessFinding, access);
    });

    it("different captures for the same rule and coordinates are refused", async () => {
      const source = encodedPair(other);
      await refused(source, await firstFinding(source));
    });

    it("identical captures for the same rule and coordinates are delivered once", async () => {
      const source = encodedPair(token);
      await delivers(source, await firstFinding(source), token);
    });

    it("a multiline capture preserves embedded newlines and multibyte text", async () => {
      const label = ["RSA", "PRIVATE", "KEY"].join(" ");
      const capture = `-----BEGIN ${label}-----\n${"FAKE".repeat(45)}\né\n${"FAKE".repeat(45)}\n-----END ${label}-----`;
      const source = `${capture}\n`;
      await delivers(source, await firstFinding(source), capture);
    });
  });

  it("a scan refuses a pipe in place of its executable without waiting for a writer", async () => {
    const trusted = await scanner();
    if (!(await trusted.scan(text("plain"))).ok) expect.unreachable();
    const file = executables.at(-1);
    if (!file) expect.unreachable();
    const folder = dirname(file);
    const mode = statSync(folder).mode & 0o777;
    // Create the FIFO in-process so the filesystem check still uses a real pipe.
    const libc = dlopen(process.platform === "darwin" ? `libSystem.B.${suffix}` : "libc.so.6", {
      mkfifo: { args: ["ptr", "u32"], returns: "i32" },
    });
    chmodSync(folder, 0o700);
    try {
      rmSync(file);
      expect(libc.symbols.mkfifo(Buffer.from(`${file}\0`), 0o600)).toBe(0);
      expect(statSync(file).isFIFO()).toBe(true);
      const calls = executables.length;
      expect(await trusted.scan(text("plain"))).toStrictEqual({ ok: false, error: { kind: "binary-not-file" } });
      expect(executables).toHaveLength(calls);
    } finally {
      libc.close();
      rmSync(file, { force: true });
      copyFileSync(binaryPath, file);
      chmodSync(file, 0o500);
      chmodSync(folder, mode);
    }
  });
});
