import { expect } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { createClient } from "@acharapakha/factory-contracts/sdk";
import type { createRegistry } from "../src/index.ts";

type Spawn = NonNullable<NonNullable<Parameters<typeof createRegistry>[1]>["spawnViewer"]>;

export function fakeViewer() {
  let commands: boolean | undefined;
  let root: string | undefined;
  const spawn: Spawn = (command, args, options) => {
    expect(command).toBe(process.execPath);
    expect(args).toEqual([expect.stringMatching(/\/apps\/viewer\/src\/main\.ts$/), "proj-1", "run-1"]);
    expect(options).toEqual({
      shell: false,
      env: { TERM: process.env.TERM },
      stdio: ["inherit", "ignore", "ignore", "ipc"],
    });
    expect(JSON.stringify({ args, options })).not.toContain("synthetic-viewer");
    const child = Object.assign(new EventEmitter(), {
      exitCode: null as number | null,
      signalCode: null,
      killed: false,
      kill() {
        return true;
      },
      send(binding: { baseUrl: string; token: string; root: string; commands?: boolean }) {
        commands = binding.commands;
        root = binding.root;
        expect(existsSync(root)).toBe(true);
        const client = createClient({ ...binding, projectId: "proj-1" });
        void client.getRunActivity("run-1").then(
          (activity) => {
            if (activity.phase === "completed") child.emit("message", "run_ended");
            child.exitCode = 1;
            child.emit("close", child.exitCode);
          },
          (error: unknown) => child.emit("error", error),
        );
        return true;
      },
    });
    return child;
  };
  return {
    spawn,
    commands: () => commands,
    expectCleaned() {
      if (!root) expect.unreachable("missing viewer directory");
      expect(existsSync(root)).toBe(false);
    },
  };
}
