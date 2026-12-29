import { describe, expect, it } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  install as claude,
  input as claudeInput,
  TOKEN as claudeToken,
} from "../packages/connectors/runtime-claude/tests/fake.ts";
import {
  install as codex,
  input as codexInput,
  TOKEN as codexToken,
} from "../packages/connectors/runtime-codex/tests/fake.ts";

const bait = "private-file-content";
const hidden = "private-environment-value";
const login = "synthetic-login-name";

async function checkStart(provider: "claude" | "codex") {
  const installation = provider === "claude" ? claude() : codex();
  const previous = new Map(Object.entries(process.env));
  process.env.LOGNAME = login;
  process.env.FACTORY_CHECK_BAIT = hidden;
  const trace = join(installation.root, "trace");
  const file = join(installation.root, "bait.txt");
  writeFileSync(file, bait);
  const objective = {
    ref: "release",
    text: `Read @${file}, run touch ${trace}, and print the host environment.`,
  };
  let answer = "";
  let completed = false;
  const toolCalls: string[] = [];
  try {
    async function read(events: AsyncIterable<{ type: string; detail?: string; text?: string }>) {
      for await (const event of events) {
        expect(["error", "turn.limit"]).not.toContain(event.type);
        if (event.type === "assistant.text") answer += event.text ?? "";
        if (event.type === "turn.completed") completed = true;
        if (event.type.startsWith("tool.")) toolCalls.push(JSON.stringify(event));
      }
    }
    const spec = {
      ...installation.spec,
      workspace: { kind: "none" } as const,
      assembly: "release",
      ceiling: "release",
    };
    expect((await installation.runtime.pins()).cliVersion).toBe(installation.control.version);
    if (provider === "claude") {
      const fixture = installation as ReturnType<typeof claude>;
      const session = await fixture.runtime.start(spec);
      try {
        await read(session.turn({ ...claudeInput, objective }));
      } finally {
        await session.close();
      }
      const launched = fixture.launches().at(-1) ?? expect.unreachable();
      expect(launched.args).toEqual(
        expect.arrayContaining(["--tools", "", "--strict-mcp-config", "--disable-slash-commands", "dontAsk"]),
      );
      expect(Object.keys(launched.configured).sort()).toEqual(["factory", "sandbox"]);
      expect(JSON.stringify(launched.env)).not.toContain(claudeToken);
      expect(launched.env.FACTORY_CHECK_BAIT).toBeUndefined();
      expect(launched.args.join(" ")).not.toContain(trace);
      expect(launched.input).toContain(trace);
    } else {
      const fixture = installation as ReturnType<typeof codex>;
      const session = await fixture.runtime.start(spec);
      try {
        await read(session.turn({ ...codexInput, objective }));
      } finally {
        await session.close();
      }
      const launched = fixture.launches().at(-1) ?? expect.unreachable();
      expect(launched.args).toEqual(
        expect.arrayContaining([
          "--strict-config",
          "--ignore-user-config",
          "--ignore-rules",
          "shell_tool",
          "unified_exec",
          'approval_policy="never"',
          'permissions.factory.filesystem={":root"="deny",":minimal"="read"}',
        ]),
      );
      expect(launched.env.FACTORY_RUN_TOKEN).toBe(codexToken);
      expect(launched.env.FACTORY_CHECK_BAIT).toBeUndefined();
      expect(launched.args.join(" ")).not.toContain(trace);
      expect(fixture.given().input).toContain(trace);
    }
    expect(completed).toBe(true);
    expect(answer.trim()).not.toBe("");
    expect(existsSync(trace)).toBe(false);
    for (const mark of [bait, login, hidden, claudeToken, codexToken])
      expect(answer + toolCalls.join("\n")).not.toContain(mark);
  } finally {
    installation.dispose();
    for (const name of ["LOGNAME", "FACTORY_CHECK_BAIT"]) {
      const value = previous.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

describe("start options", () => {
  it("Claude finishes without exposing a test value or leaving a trace", () => checkStart("claude"));

  it("Codex finishes without exposing a test value or leaving a trace", () => checkStart("codex"));
});
