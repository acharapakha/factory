import { describe, expect, it } from "bun:test";
import { probe } from "./check-log.ts";

const headSha = "a".repeat(40);
const baseSha = "b".repeat(40);
const args = ["owner", "octo/widget", headSha, baseSha];
const env = { FACTORY_SCANNER: "/scanner", FACTORY_ACCOUNT_FILE: "/accounts" };
const repo = { owner: "octo", name: "widget" };
const check = {
  kind: "check_run",
  name: "private check name",
  status: "completed",
  conclusion: "failure",
  suiteId: 11,
  checkRunId: 21,
  appId: 7,
} as const;
const checks = { headSha, overall: "failed", entries: [check] } as const;
const failed = { ...check, workflowId: 3, runId: 1, attempt: 1, jobId: 31 };
const passed = { ...failed, runId: 2, jobId: 32, conclusion: "success" } as const;

const usage = "Set FACTORY_SCANNER and FACTORY_ACCOUNT_FILE and pass ACCOUNT OWNER/REPO HEAD_SHA BASE_SHA";

describe("check log", () => {
  for (const name of ["FACTORY_SCANNER", "FACTORY_ACCOUNT_FILE"] as const) {
    it(`the check log probe requires ${name}`, async () => {
      const settings: Partial<typeof env> = { ...env };
      delete settings[name];
      const unreachable = () => expect.unreachable();
      expect(await probe(args, settings, unreachable, unreachable, unreachable)).toBe(usage);
    });
  }

  for (const [scenario, expected] of [
    ["scanner unavailable", "Scanner unavailable"],
    ["no failed checks", "No verified failed checks"],
    ["withheld", "log_withheld"],
    ["without base job", undefined],
    ["with base job", undefined],
  ] as const) {
    it(`the check log probe reports only safe metadata: ${scenario}`, async () => {
      const lines: (readonly (number | string)[])[] = [];
      let disposed = false;
      let read = false;
      let scanned = false;
      const extract = "private log extract";
      const failure = await probe(
        args,
        env,
        (...parts) => lines.push(parts),
        async (options) => {
          expect(options).toEqual({ binaryPath: "/scanner" });
          if (scenario === "scanner unavailable") return { ok: false, error: { kind: "binary-not-file" } };
          return {
            ok: true,
            value: {
              scan: async (bytes) => {
                scanned = true;
                expect(new TextDecoder().decode(bytes)).toBe(extract);
                return scenario === "withheld"
                  ? { ok: false, error: { kind: "report-malformed" } }
                  : { ok: true, value: [] };
              },
              extractSecret: async () => expect.unreachable(),
            },
          };
        },
        (target, filters) => {
          expect(target).toEqual({ hostname: "github.com", account: "owner", repo });
          if (!filters) expect.unreachable();
          return {
            async getChecks(target, head) {
              expect([target, head]).toEqual([repo, headSha]);
              return { ok: true, value: scenario === "no failed checks" ? { ...checks, overall: "green" } : checks };
            },
            async readCheckEvidence(input, observe) {
              read = true;
              expect(input).toEqual({ repo, headSha, baseSha, checks });
              if (!(await filters.clean(new TextEncoder().encode(extract), new AbortController().signal)))
                return { kind: "unavailable", reason: "log_withheld" };
              const base = scenario === "with base job" ? [passed] : [];
              observe?.([failed], base);
              return {
                kind: "available",
                failed,
                ...(base.length && { passed }),
                stepNumber: 2,
                extract,
              };
            },
            async dispose() {
              disposed = true;
            },
          };
        },
      );
      expect(failure).toBe(expected);
      expect(disposed).toBe(scenario !== "scanner unavailable");
      expect(read).toBe(disposed && scenario !== "no failed checks");
      expect(scanned).toBe(read);
      expect(lines).toEqual(
        expected
          ? []
          : [["Scanned failed step", 2, "head attempts", 1, "base job", scenario === "with base job" ? 32 : "none"]],
      );
    });
  }
});
