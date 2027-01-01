import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Control } from "./fake.ts";

function recorded(name: string): Record<string, unknown>[] {
  const text = readFileSync(join(import.meta.dirname, "recordings", `${name}.jsonl`), "utf8");
  return text
    .trimEnd()
    .split("\n")
    .map((entry) => JSON.parse(entry));
}

export async function play(
  control: Control,
  args: readonly string[],
  stdout: NodeJS.WritableStream,
  hold: (interrupt?: () => Promise<void>) => Promise<number>,
  subprocess?: (scenario: string) => void,
): Promise<number> {
  const option = (name: string): string | undefined => {
    const at = args.indexOf(name);
    return at < 0 ? undefined : args[at + 1];
  };
  const session = option("--session-id") ?? option("--resume") ?? "none";

  const write = (text: string | Uint8Array) => new Promise<void>((done) => stdout.write(text, () => done()));
  const line = (value: object) => write(`${JSON.stringify(value).replaceAll("{{session}}", session)}\n`);

  const { scenario, version } = control;
  const [init, call, answer, , text, result] = recorded("start");
  const start = { ...init, claude_code_version: version };
  const other = (frame: object | undefined, id: string) =>
    JSON.parse(JSON.stringify(frame).replaceAll("call_1", id)) as Record<string, unknown>;
  const said = (words: string) => ({
    ...text,
    message: { role: "assistant", content: [{ type: "text", text: words }] },
  });
  const replied = (id: string, content: string) => ({
    ...answer,
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: true }] },
  });
  const complete = [start, said("h\u00e9llo \u{1f642}"), call, answer, result];
  const frames = async (list: readonly (object | undefined)[]) => {
    for (const frame of list) if (frame !== undefined) await line(frame);
  };
  if (existsSync(join(import.meta.dirname, "recordings", `${scenario}.jsonl`))) {
    const list = recorded(scenario);
    const exit = list.pop()?.exit;
    await frames(list.map((frame) => (frame.subtype === "init" ? { ...frame, claude_code_version: version } : frame)));
    return Number(exit);
  }
  switch (scenario) {
    case "missing-session-result":
    case "missing-session-more":
      await line({
        type: "result",
        subtype: "error_during_execution",
        is_error: true,
        session_id: "{{session}}",
        errors: ["No conversation found with session ID: {{session}}"],
        usage: { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
      });
      if (scenario === "missing-session-more") await frames([control.frame]);
      return 1;
    case "missing-session-stderr":
      return 1;
    case "completed":
      await frames(complete);
      return 0;
    case "completed_split":
      for (const frame of complete)
        for (const byte of Buffer.from(`${JSON.stringify(frame).replaceAll("{{session}}", session)}\n`)) {
          await write(Uint8Array.of(byte));
          await new Promise((next) => setImmediate(next));
        }
      return 0;
    case "duplicate_result":
      await frames([...complete, result]);
      return 0;
    case "wrong_session":
      await frames([{ ...start, session_id: "00000000-0000-4000-8000-000000000000" }, result]);
      return 0;
    case "unpaired_tool":
      await frames([start, answer, result]);
      return 0;
    case "deceptive_text":
      await frames([start, said(control.text ?? ""), call, answer, result]);
      return 0;
    case "unknown_frame":
      await frames([start, control.frame ?? { type: "mystery" }, result]);
      return 0;
    case "truncated":
      await frames([start, text]);
      return 0;
    case "mixed_tools":
      await frames([
        ...[start, other(call, "a"), other(answer, "a")],
        ...[other(call, "b"), replied("b", "Permission to use mcp__factory__record_evidence has been denied because")],
        ...[other(call, "c"), replied("c", "failed"), result],
      ]);
      return 0;
    case "bad_utf8":
      await line(start);
      await write(Buffer.from(`${JSON.stringify(said("?"))}\n`.replace("?", "\xff"), "latin1"));
      await line(result ?? {});
      return 0;
    case "failed_exit":
      await frames(complete);
      return 1;
    case "open_call":
      await frames([start, call, result]);
      return 0;
    case "override":
      await frames([{ ...start, ...control.init }, result]);
      return 0;
    case "result_override":
      await frames([
        start,
        ...(control.frames ?? []),
        { ...result, ...control.result },
        ...(control.afterResult ?? []),
      ]);
      return control.exit ?? 0;
    // Ends only when it is told to, and then with exit code 0.
    case "lingers":
      await frames(complete);
      return hold(async () => {});
    case "host_tool": {
      const own = { ...call, message: { role: "assistant", content: [{ type: "tool_use", id: "x", name: "Read" }] } };
      const said = { type: "tool_result", tool_use_id: "x", content: control.text, is_error: control.failed === true };
      const reply = control.text === undefined ? [] : [{ ...answer, message: { role: "user", content: [said] } }];
      await frames([start, own, ...reply, result]);
      return 0;
    }
    case "other_session":
      await frames([start, { ...text, session_id: "00000000-0000-4000-8000-000000000000" }, result]);
      return 0;
    case "strange_error":
      await frames([start, { ...text, error: "x", message: { content: [{ type: "mystery" }] } }, result]);
      return 0;
    // One byte more than a frame may have, with its line end in the same write.
    case "long_frame": {
      await line(start);
      const short = JSON.stringify(text).replaceAll("{{session}}", session);
      await write(`${short}${" ".repeat(16 * 1024 * 1024 + 1 - short.length)}\n`);
      await line(result ?? {});
      return 0;
    }
    // Leaves a folder that can't be emptied.
    case "locks": {
      const folder = join(dirname(option("--mcp-config") ?? ""), "a-locked");
      mkdirSync(folder);
      writeFileSync(join(folder, "file"), "");
      chmodSync(folder, 0o500);
      await frames(complete);
      return 0;
    }
    // Answers an interrupt as the real program does: a failed result and exit code 0.
    case "hold": {
      const interrupted = hold(() => frames(recorded("stop").slice(-3, -1)));
      await line(start);
      return interrupted;
    }
    case "stubborn":
    case "leaves_child":
    case "escapes":
      if (!subprocess) throw new Error("requires a process group");
      subprocess(scenario);
      if (scenario === "stubborn") {
        await line(start);
        return hold();
      }
      await frames(complete);
      return 0;
    case "launch_blocked":
      return hold();
    default:
      throw new Error(`no scenario ${scenario}`);
  }
}
