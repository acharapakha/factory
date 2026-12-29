import "@acharapakha/factory-testkit-processes";
import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { type CodexHost, codexRuntime } from "@acharapakha/factory-connectors/runtime-codex";
import { HostProblem } from "@acharapakha/factory-platform/host-program";
import { input, install, PROFILE, TOKEN, TOOLS } from "./fake.ts";
import { alive, memoryHost } from "./process.ts";

describe("session programs", () => {
  it("a process outside the group can't keep the turn open", async () => {
    const installation = install();
    installation.set({ scenario: "frames" });
    const children: number[] = [];
    const host = memoryHost(
      installation.control,
      ({ args }, child) => {
        if (args[0] === "exec") children.push(child.pid);
      },
      () => {},
      () => {},
    );
    const launch = host.launch ?? expect.unreachable("missing in-memory launch");
    const withHeldOutput: NonNullable<CodexHost["launch"]> = async (command) => {
      const running = await launch(command);
      async function* output() {
        yield* running.output;
        expect(await running.ended).toBe(0);
        // The leader finished successfully, but the host detected that its output pipe was held open.
        throw new HostProblem("fatal", "process_left_behind");
      }
      return { ...running, output: output() };
    };
    try {
      const runtime = codexRuntime(
        {
          program: join(installation.root, "bin", "codex"),
          profile: PROFILE,
          tools: TOOLS,
          runToken: async () => TOKEN,
        },
        { ...host, launch: withHeldOutput },
      );
      const handle = await runtime.start(installation.spec);
      const events = [];
      for await (const event of handle.turn(input)) events.push(event);
      expect(events[0]).toMatchObject({ type: "session.started" });
      expect(events.at(-1)).toStrictEqual({ type: "error", errorClass: "fatal", detail: "process_left_behind" });
      expect(children).toHaveLength(1);
      expect(children.filter(alive)).toStrictEqual([]);
      expect(existsSync(installation.spec.runDir)).toBe(false);
    } finally {
      installation.dispose();
    }
  });
});
