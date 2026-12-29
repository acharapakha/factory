import { describe, expect, it } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { openScanner } from "@acharapakha/factory-platform/scan";
import { runEngine } from "@acharapakha/factory-platform/scan/engine";
import { type Call, standInFor } from "@acharapakha/factory-testkit-processes";
import { PROVIDER_TOKENS } from "./support/fixtures.ts";

const binaryPath = join(import.meta.dirname, "gitleaks");
const tokens = new Map(Object.entries(PROVIDER_TOKENS).map(([rule, token]) => [String(token), rule]));
const input = [...tokens.keys()].join("\n");

function report(stdin: string) {
  return {
    stdout: JSON.stringify(
      stdin.split("\n").flatMap((token, index) => {
        const rule = tokens.get(token);
        return rule
          ? [{ RuleID: rule, StartLine: index + 1, EndLine: index + 1, StartColumn: 1, EndColumn: token.length }]
          : [];
      }),
    ),
  };
}

const sandbox = process.platform === "darwin" ? "sandbox-exec" : "unshare";
const policy =
  sandbox === "sandbox-exec"
    ? ["-p", "(version 1)(allow default)(deny network*)"]
    : ["--user", "--map-root-user", "--net"];

async function scan(sandboxed: boolean, inspect: (call: Call) => void = () => {}) {
  const wrapper = (call: Call) => {
    inspect(call);
    expect(call.args.slice(policy.length, policy.length + 2)).toEqual([binaryPath, "stdin"]);
    return report(call.input);
  };
  standInFor({ gitleaks: (call) => report(call.input), [sandbox]: wrapper });
  const opened = await openScanner(
    { binaryPath },
    {
      executable: async () => ok(binaryPath),
      run: (call) =>
        runEngine(
          sandboxed ? { ...call, executable: sandbox, args: [...policy, call.executable, ...call.args] } : call,
        ),
    },
  );
  if (!opened.ok) throw new Error(JSON.stringify(opened.error));
  return opened.value.scan(Buffer.from(input));
}

describe("no network", () => {
  it("a scan in a sandbox without network gives the same findings", async () => {
    const open = await scan(false);
    expect(await scan(true)).toStrictEqual(open);
    if (!open.ok) throw new Error(JSON.stringify(open.error));
    expect(open.value.map((finding) => finding.rule)).toEqual([...tokens.values()]);
  });

  it("the sandbox does deny network", async () => {
    let checked = false;
    const result = await scan(true, (call) => {
      if (call.program === "sandbox-exec") {
        expect(call.args.slice(0, 2)).toEqual(["-p", "(version 1)(allow default)(deny network*)"]);
      } else {
        expect(call.program).toBe("unshare");
        expect(call.args.slice(0, 3)).toEqual(["--user", "--map-root-user", "--net"]);
      }
      expect(Object.keys(call.env)).toEqual(["GITLEAKS_CONFIG_TOML"]);
      expect(call.args).toContain("--report-path=-");
      expect(call.input).toBe(input);
      if (!call.cwd) throw new Error("Scanner did not set a working directory");
      expect(readdirSync(call.cwd)).toEqual([]);
      checked = true;
    });
    expect(result.ok).toBe(true);
    expect(checked).toBe(true);
  });
});
