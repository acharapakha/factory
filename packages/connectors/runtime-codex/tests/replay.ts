import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type CodexHost, codexRuntime } from "@acharapakha/factory-connectors/runtime-codex";
import { type Program, standInFor } from "@acharapakha/factory-testkit-processes";
import { install, MODEL, PROFILE, TOOLS } from "./fake.ts";

const installations: ReturnType<typeof install>[] = [];

export function closeCodexReplays() {
  const cleanup = new DisposableStack();
  for (const copy of installations.splice(0)) cleanup.defer(() => copy.dispose());
  cleanup.dispose();
}

export function replayCodex(alternate: boolean, reply: Program, runToken: () => Promise<string>) {
  const copy = install();
  installations.push(copy);
  const program = alternate ? join(copy.root, "alternate", "codex") : join(copy.root, "bin", "codex");
  if (alternate) {
    mkdirSync(dirname(program), { mode: 0o700 });
    writeFileSync(program, "alternate fixture", { mode: 0o700 });
  }
  standInFor({
    [program]: (call) => {
      switch (call.args[0]) {
        case "--version":
          return { stdout: "codex-cli 0.179.0\n" };
        case "debug":
          return { stdout: JSON.stringify({ models: [MODEL] }) };
        default:
          return reply(call);
      }
    },
  });
  // The host seam keeps the process-group watcher out of the replay and captures the RPC input.
  const commands: { path: string; cwd: string; sent: (string | null)[] }[] = [];
  const host: CodexHost = {
    run: async ({ path, args, env, cwd, input }) => execFileSync(path, args, { env, cwd, input, encoding: "utf8" }),
    launch: async ({ path, args, env, cwd, input }) => {
      const sent: (string | null)[] = [];
      commands.push({ path, cwd, sent });
      const held = input?.includes("Count slowly") === true;
      const exit = Promise.withResolvers<number>();
      let stdout = "";
      let complaint = "";
      try {
        stdout = execFileSync(path, args, { env, cwd, input: input ?? "", encoding: "utf8" });
      } catch (error) {
        if (!(error instanceof Error && "stderr" in error && typeof error.stderr === "string")) throw error;
        complaint = error.stderr;
      }
      if (!held) exit.resolve(complaint === "" ? 0 : 1);
      return {
        output: (async function* () {
          for (const line of stdout.match(/[^\n]+\n/g) ?? []) yield Buffer.from(line);
          await exit.promise;
        })(),
        send: (message) => {
          sent.push(message);
        },
        complaint: async () => complaint,
        ended: exit.promise,
        stop: async () => {
          exit.resolve(1);
        },
      };
    },
  };
  return {
    copy,
    commands,
    program,
    runtime: codexRuntime({ program, profile: PROFILE, tools: TOOLS, runToken }, host),
  };
}
