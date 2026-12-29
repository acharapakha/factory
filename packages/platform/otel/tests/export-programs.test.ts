import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { ok } from "@acharapakha/factory-contracts/kernel";
import { withGenAiSpan } from "@acharapakha/factory-platform/otel";
import { openScanner } from "@acharapakha/factory-platform/scan";
import { runEngine } from "@acharapakha/factory-platform/scan/engine";
import { standInFor } from "@acharapakha/factory-testkit-processes";
import { collect } from "./support/collector.ts";
import { PROJECT, start } from "./support/telemetry.ts";

const turn = (requestModel: string) =>
  withGenAiSpan(
    "session.turn",
    { projectId: PROJECT, operationName: "chat", providerName: "openai", requestModel },
    async () => {},
  );

describe("export programs", () => {
  // A format-valid model identifier can still be a credential.
  it("a real scan prevents a credential and allows subsequent clean telemetry", async () => {
    const binaryPath = join(import.meta.dirname, "gitleaks");
    const rule = "google-oauth-access-token";
    const inputs: string[] = [];
    standInFor({
      gitleaks: ({ args, env, input }) => {
        expect(args[0]).toBe("stdin");
        expect(args).toContain("--redact=100");
        expect(env.GITLEAKS_CONFIG_TOML).toContain(`id = "${rule}"`);
        inputs.push(input);
        const findings = input.split("\n").flatMap((line, index) => {
          const match = /\bya29\.[A-Za-z0-9_-]{20,}/.exec(line);
          return match
            ? [
                {
                  RuleID: rule,
                  StartLine: index + 1,
                  EndLine: index + 1,
                  StartColumn: match.index + 1,
                  EndColumn: match.index + match[0].length,
                },
              ]
            : [];
        });
        return { stdout: JSON.stringify(findings) };
      },
    });
    const opened = await openScanner({ binaryPath }, { executable: async () => ok(binaryPath), run: runEngine });
    if (!opened.ok) expect.unreachable(JSON.stringify(opened.error));
    const c = collect();
    const h = start({ scanner: opened.value });
    const credential = ["ya29", `FAKE${"AbCd1234".repeat(4)}`].join(".");
    await turn(credential);
    await h.forceFlush();
    await turn("model-2");
    await h.shutdown();
    expect(inputs.some((input) => input.includes(credential))).toBe(true);
    expect(inputs.some((input) => input.includes("model-2"))).toBe(true);
    expect(c.spans.map((s) => s.attributes["gen_ai.request.model"])).toStrictEqual(["model-2"]);
    if (!c.points().some((p) => p.attributes.reason === "scan_finding")) expect.unreachable();
  });
});
