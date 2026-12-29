import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import type { ClaudeValues } from "@acharapakha/factory-connectors/runtime-claude";
import type { RuntimeEvent, SessionHandle } from "@acharapakha/factory-ports/worker-runtime";
import { input, TOKEN, TOOLS } from "./fake.ts";
import { closeReplays, init, jsonLines, option, replayClaude, result, toolFrames } from "./replay.ts";
import { verifyStreamQuota } from "./stream-quota.ts";

describe("claude", () => {
  afterEach(closeReplays);

  it("the installed program works through a tool server, resumes and refuses a wrong token", async () => {
    let token = TOKEN;
    let stdout = "";
    let originalSession: string | undefined;
    let refused = 0;
    const { runtime, spec } = replayClaude(
      ({ args, env, input: stdin }) => {
        const configPath = option(args, "--mcp-config");
        expect(configPath).toStartWith(spec.runDir);
        expect(option(args, "--setting-sources")).toBe("");
        expect(args.join(" ")).not.toContain(token);
        expect(JSON.stringify(env)).not.toContain(token);
        expect(stdin).not.toContain(token);
        const config: unknown = JSON.parse(readFileSync(configPath, "utf8"));
        expect(config).toStrictEqual({
          mcpServers: {
            factory: {
              type: "http",
              url: spec.gatewayUrl,
              headers: { Authorization: `Bearer ${token}` },
              timeout: 7_260_000,
            },
            sandbox: {
              type: "http",
              url: spec.workspaceToolsUrl,
              headers: { Authorization: `Bearer ${token}` },
              timeout: 7_260_000,
            },
          },
        });
        const resume = args.includes("--resume");
        const id = option(args, resume ? "--resume" : "--session-id");
        if (resume) expect(id).toBe(originalSession ?? expect.unreachable("resume without a started session"));
        if (token !== TOKEN) {
          refused += 1;
          stdout = jsonLines([init(id, false)]);
          return { stdout };
        }
        originalSession = id;
        const tool = resume ? TOOLS[0] : TOOLS[1];
        expect(stdin).toContain(resume ? "Call record_evidence once" : "Call read_file once");
        stdout = jsonLines([
          init(id),
          ...toolFrames(id, tool, resume ? "ok" : "The word is heron."),
          {
            type: "rate_limit_event",
            session_id: id,
            rate_limit_info: { status: "allowed", rateLimitType: "seven_day" },
          },
          {
            type: "assistant",
            parent_tool_use_id: null,
            session_id: id,
            message: { content: [{ type: "text", text: "heron" }] },
          },
          result(id, { input_tokens: 4, cache_creation_input_tokens: 2, cache_read_input_tokens: 3, output_tokens: 1 }),
        ]);
        return { stdout };
      },
      async () => token,
    );

    const run = async (handle: SessionHandle<ClaudeValues>, text: string) => {
      const events: RuntimeEvent<ClaudeValues>[] = [];
      for await (const event of handle.turn({ ...input, objective: { ...input.objective, text } })) events.push(event);
      expect(existsSync(spec.runDir)).toBe(false);
      return verifyStreamQuota(events, Buffer.from(stdout));
    };
    const checkCompleted = (events: RuntimeEvent<ClaudeValues>[], tool: string) => {
      expect(events.at(-1)).toStrictEqual({ type: "turn.completed", stopReason: "end" });
      expect(events.filter((event) => event.type === "assistant.text")).toStrictEqual([
        { type: "assistant.text", text: "heron" },
      ]);
      expect(
        events.filter((event) => event.type === "tool.requested" || event.type === "tool.completed"),
      ).toStrictEqual([
        { type: "tool.requested", tool, callId: "call_1" },
        { type: "tool.completed", tool, callId: "call_1", status: "ok" },
      ]);
    };
    const first = await run(await runtime.start(spec), "Call read_file once. Answer with the word it gives.");
    checkCompleted(first, TOOLS[1]);
    const started = first[0];
    if (started?.type !== "session.started") expect.unreachable();
    const ref = runtime.sessionRef(started.nativeSessionId);
    const second = await run(
      await runtime.resume(ref, spec),
      "Call record_evidence once. Then answer with the word from before.",
    );
    checkCompleted(second, TOOLS[0]);

    token = `${TOKEN}-wrong`;
    for (const handle of [await runtime.start(spec), await runtime.resume(ref, spec)]) {
      const before = refused;
      expect(await run(handle, "Answer with ok.")).toStrictEqual([
        { type: "error", errorClass: "transient", detail: "tool_server_unavailable" },
      ]);
      expect(refused).toBe(before + 1);
    }
  });
});
