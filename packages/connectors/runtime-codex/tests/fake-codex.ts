// A stand-in for the Codex program: `node fake-codex.ts <control file> <the program's own arguments>`.

import { expect } from "bun:test";
import { spawn } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import type { Control, Launch } from "./fake.ts";

const [controlFile = "", ...args] = process.argv.slice(2);
const control: Control = JSON.parse(readFileSync(controlFile, "utf8"));
const leaks = (name: string): boolean => control.leaks.includes(name);
const env = process.env;

const write = (text: string | Uint8Array) => new Promise<void>((done) => process.stdout.write(text, () => done()));
const resumed = args.includes("resume") ? args[args.indexOf("resume") + 1] : undefined;
const session =
  control.scenario === "wrong_session"
    ? "01a2b44f-0000-7000-8000-00000000000b"
    : (resumed ?? "01a2b44f-0000-7000-8000-00000000000a");
const line = (value: object) => write(`${JSON.stringify(value).replaceAll("{{session}}", session)}\n`);
const read = (path: string): string => (existsSync(path) ? readFileSync(path, "utf8") : "");
const hold = async () => {
  await delay(60_000);
  return 0;
};

/** The switches, read as the real program reads them. */
const settings = new Map(
  args.flatMap((arg, at) => {
    const cut = arg.indexOf("=");
    return args[at - 1] === "-c" ? [[arg.slice(0, cut), arg.slice(cut + 1)] as const] : [];
  }),
);
const text = (name: string): string => JSON.parse(settings.get(name) ?? '""');
const recorded = (name: string): Record<string, unknown>[] =>
  read(join(import.meta.dirname, "recordings", `${name}.jsonl`))
    .trimEnd()
    .split("\n")
    .map((entry) => JSON.parse(entry));

async function play(): Promise<number> {
  const { scenario } = control;
  const frames = async (list: readonly object[]) => {
    for (const frame of list) await line(frame);
  };
  if (existsSync(join(import.meta.dirname, "recordings", `${scenario}.jsonl`))) {
    const list = recorded(scenario);
    await frames(list);
    return list.at(-1)?.type === "turn.completed" ? 0 : 1;
  }
  const start = [{ type: "thread.started", thread_id: session }, { type: "turn.started" }];
  const said = (words: string) => ({
    type: "item.completed",
    item: { id: "item_9", type: "agent_message", text: words },
  });
  const item = { id: "item_1", type: "mcp_tool_call", server: "sandbox", tool: "read_file" };
  const call = { type: "item.started", item: { ...item, status: "in_progress" } };
  const answer = { type: "item.completed", item: { ...item, status: "completed" } };
  // The real program counts the tokens of the whole thread. A resumed one had one such turn before.
  const turns = resumed === undefined ? 1 : 2;
  const usage = { input_tokens: 5 * turns, cached_input_tokens: 2 * turns, output_tokens: 3 * turns };
  const result = { type: "turn.completed", usage };
  const complete = [...start, said("h\u00e9llo \u{1f642}"), call, answer, result];
  switch (scenario) {
    case "reasoning": {
      const list = recorded("called");
      list.splice(2, 0, { type: "item.completed", item: { type: "reasoning", text: "private" } });
      await frames(list);
      return 0;
    }
    case "completed":
    case "wrong_session":
      await frames(complete);
      return 0;
    case "invalid_session":
      await line({ type: "thread.started", thread_id: "--last" });
      return 0;
    case "completed_split":
      for (const frame of complete)
        for (const byte of Buffer.from(`${JSON.stringify(frame)}\n`)) {
          await write(Uint8Array.of(byte));
          await new Promise((next) => setImmediate(next));
        }
      return 0;
    case "limit":
      await frames(recorded("usage-limit"));
      return 1;
    case "duplicate_result":
      await frames([...complete, result]);
      return 0;
    case "unpaired_tool":
      await frames([...start, answer, result]);
      return 0;
    case "deceptive_text":
      await frames([...start, said(control.text ?? ""), call, answer, result]);
      return 0;
    case "unknown_frame":
      await frames([...start, control.frame ?? { type: "mystery" }, result]);
      return 0;
    case "frames":
      await frames([...start, ...(control.list ?? []), result]);
      return 0;
    case "result":
      await frames([...start, control.frame ?? result]);
      return 1;
    case "truncated":
      await frames([...start, said("x")]);
      return 0;
    case "mixed_tools":
      await frames(recorded("mixed-tools"));
      return 0;
    case "bad_utf8":
      await frames(start);
      await write(Buffer.from(`${JSON.stringify(said("?"))}\n`.replace("?", "\xff"), "latin1"));
      await line(result);
      return 0;
    case "failed_exit":
      await frames(control.list ? [...start, ...control.list, result] : complete);
      return 1;
    // Says why it doesn't start, and beside it something that nobody may store.
    case "no_start":
      process.stderr.write(`${control.text}: someone@example.com\n`);
      return 1;
    // The cause stands behind more than anybody keeps of a complaint. The pause makes it two parts.
    case "long_complaint":
      process.stderr.write("x".repeat(60_000));
      await delay(200);
      process.stderr.write(`${"y".repeat(6_000)}${control.text}\n`);
      return 1;
    // The real program ends at an interrupt with exit code 1 and without a last line.
    case "hold":
      process.on("SIGINT", () => process.exit(1));
      await frames(start);
      return hold();
    case "stubborn": {
      process.on("SIGINT", () => {});
      const child = spawn("/bin/sh", ["-c", "trap '' INT TERM; while :; do sleep 1; done"], { stdio: "inherit" });
      appendFileSync(`${controlFile}.children`, `${child.pid}\n`);
      await frames(start);
      return hold();
    }
    case "lingers":
      process.on("SIGINT", () => process.exit(0));
      await frames(complete);
      return hold();
    // One byte more than a line may have, with its end in the same write.
    case "long_frame": {
      await frames(start);
      const short = JSON.stringify(said("x"));
      await write(`${short}${" ".repeat(16 * 1024 * 1024 + 1 - short.length)}\n`);
      await line(result);
      return 0;
    }
    // A process outside the group that keeps the output open.
    case "escapes": {
      const child = spawn("/bin/sleep", ["60"], { stdio: ["ignore", "inherit", "ignore"], detached: true });
      appendFileSync(`${controlFile}.children`, `${child.pid}\n`);
      child.unref();
      await frames(complete);
      return 0;
    }
    // Leaves a folder that can't be emptied.
    case "locks":
      mkdirSync("../a-locked");
      writeFileSync("../a-locked/file", "");
      chmodSync("../a-locked", 0o500);
      await frames(complete);
      return 0;
    case "launch_blocked":
      return hold();
    default:
      throw new Error(`no scenario ${scenario}`);
  }
}

appendFileSync(
  `${controlFile}.launches`,
  `${JSON.stringify({ pid: process.pid, args, env: { ...env }, cwd: process.cwd() } satisfies Omit<Launch, "input" | "files">)}\n`,
);

switch (args[0]) {
  case "app-server": {
    // The server needs stdin open until the reply. A clean shutdown gives it EOF.
    let step = 0;
    for await (const input of createInterface({ input: process.stdin })) {
      const message = JSON.parse(input);
      if (++step === 1) {
        expect(message.method).toBe("initialize");
        expect(message.id).toBe(1);
        expect(message.params.clientInfo.name).toBe("factory");
        await line({ method: "remoteControl/status/changed", params: { serverName: "private" } });
        const result = { userAgent: "fake", codexHome: env.CODEX_HOME, platformFamily: "unix", platformOs: "macos" };
        await line({ id: 1, result });
      } else if (step === 2) {
        expect(message).toStrictEqual({ method: "initialized" });
      } else if (message.method === "account/read") {
        expect(message).toStrictEqual({ id: 2, method: "account/read", params: { refreshToken: false } });
        await line({ id: 2, result: { account: control.account } });
      } else {
        const id = step - 1;
        expect(message).toStrictEqual({
          id,
          method: "account/rateLimits/read",
          params: { excludeResetCreditDetails: true },
        });
        if (control.scenario === "silent") {
          process.on("SIGINT", () => {});
          await hold();
        }
        await line(control.frame ? { id, ...control.frame } : { id, error: { code: -32600, message: "private" } });
      }
    }
    expect(step === 3 || step === 4).toBeTruthy();
    process.exit(control.scenario === "failed_exit" ? 1 : 0);
    break;
  }
  case "--version": {
    // It leaves something in its home that can't be removed.
    if (leaks("versionLocks")) {
      mkdirSync(join(env.HOME ?? "", "locked"));
      writeFileSync(join(env.HOME ?? "", "locked", "file"), "");
      chmodSync(join(env.HOME ?? "", "locked"), 0o500);
    }
    if (leaks("versionHangs")) {
      appendFileSync(`${controlFile}.children`, `${process.pid}\n`);
      await hold();
    }
    console.log(`codex-cli ${control.version}`);
    break;
  }
  case "debug":
    await write(JSON.stringify(control.models));
    process.exit(0);
    break;
  default: {
    let input = "";
    for await (const chunk of process.stdin) input += chunk;
    writeFileSync(
      `${controlFile}.last`,
      JSON.stringify({
        input,
        instructions: read(text("model_instructions_file")),
        catalogue: read(text("model_catalog_json")),
      }),
    );
    process.exit(await play());
  }
}
