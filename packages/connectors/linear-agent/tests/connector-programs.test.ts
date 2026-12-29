import { describe, expect, spyOn, test } from "bun:test";
// biome-ignore lint/style/noRestrictedImports: Extend the testkit’s mocked spawn with the gate control socket.
import * as childProcess from "node:child_process";
import { Socket } from "node:net";
import { linearAgentWorkSource } from "@acharapakha/factory-connectors/linear-agent";
import type { WorkSourceResult } from "@acharapakha/factory-ports/work-source";
import { type Answer, type Call, standInFor } from "@acharapakha/factory-testkit-processes";
import { agentOptions, FakeLinear } from "./fake-agent.ts";

const errorKind = (result: WorkSourceResult<unknown>) => (result.ok ? "success" : result.error.kind);
const processes: {
  spawn(program: string, args: readonly string[], options: childProcess.SpawnOptions): childProcess.ChildProcess;
} = childProcess;
const issue = { kind: "identifier", identifier: "TST-1" } as const;

function watchedAgent(output = "") {
  const started = Promise.withResolvers<Call>();
  const agentAnswer = Promise.withResolvers<Answer>();
  const watcherAnswer = Promise.withResolvers<Answer>();
  const signals: Array<[number, string | number | undefined]> = [];
  let leader: childProcess.ChildProcess | undefined;
  let watcher: Call | undefined;
  let control: Socket | undefined;
  let watcherReady = false;

  standInFor({
    sh(call) {
      switch (call.args[2]) {
        case "gate":
          setImmediate(() => control?.emit("data", "+"));
          return agentAnswer.promise;
        case "watch":
          watcher = call;
          return watcherAnswer.promise;
        default:
          throw new Error(`Unexpected shell call: ${call.args.join(" ")}`);
      }
    },
  });
  const spawn = processes.spawn;
  // The shared process stand-in provides the three standard streams. Add the gate's control socket.
  const spawning = spyOn(processes, "spawn").mockImplementation((program, args, options) => {
    expect(options.detached).toBe(true);
    const child = spawn(program, args, options);
    if (args[2] === "gate") {
      const socket = new Socket();
      socket._write = (chunk, _encoding, done) => {
        expect(watcherReady).toBe(true);
        expect(String(chunk)).toBe("go\n");
        done();
      };
      control = socket;
      const stdio: childProcess.ChildProcess["stdio"] = [child.stdin, child.stdout, child.stderr, socket, undefined];
      Object.assign(child, { stdio });
      leader = child;
      child.stdin?.once("data", (chunk: Buffer) => {
        started.resolve({
          program,
          args,
          cwd: options.cwd?.toString(),
          env: options.env ?? {},
          input: String(chunk),
        });
        if (output) child.stdout?.push(output);
      });
    } else {
      child.once("spawn", () =>
        setImmediate(() => {
          watcherReady = true;
          child.stdout?.push("+");
        }),
      );
      child.stdin?.on("data", (chunk: Buffer) => {
        expect(String(chunk)).toBe("done\n");
        watcherAnswer.resolve({ status: 0 });
      });
    }
    return child;
  });
  const killing = spyOn(process, "kill").mockImplementation((pid, signal) => {
    signals.push([pid, signal]);
    if (leader?.pid === undefined || pid !== -leader.pid || leader.signalCode !== null || leader.exitCode !== null) {
      throw Object.assign(new Error("No such process group"), { code: "ESRCH" });
    }
    expect(signal).toBe("SIGKILL");
    leader.kill("SIGKILL");
    return true;
  });

  return {
    started: started.promise,
    watcher: () => watcher,
    group: () => -(leader?.pid ?? 0),
    signals,
    finish: () => agentAnswer.resolve({ status: 0 }),
    restore() {
      agentAnswer.resolve({ signal: "SIGKILL" });
      watcherAnswer.resolve({ status: 0 });
      spawning.mockRestore();
      killing.mockRestore();
    },
  };
}

function sourceFor(timeoutMs = 20_000) {
  const { run: _fake, ...options } = agentOptions(new FakeLinear(), { timeoutMs });
  // The host checks executability before its process seam. The testkit intercepts all launches.
  return linearAgentWorkSource({ ...options, agent: { ...options.agent, executable: process.execPath } });
}

describe("the real process", () => {
  test("the agent and its child end when the host is killed", async () => {
    const agent = watchedAgent();
    const source = sourceFor();
    try {
      const pending = source.health();
      const call = await agent.started;
      expect(call.input).toContain("GetCurrentUser");
      expect(agent.watcher()?.args.slice(2)).toStrictEqual(["watch", String(-agent.group())]);
      const script = agent.watcher()?.args[1];
      expect(script).toContain('read -r end && [ "$end" = done ] && exit 0');
      expect(script).toContain('kill -s KILL -- "-$1"');
      agent.finish();
      await pending;
    } finally {
      await source.dispose();
      agent.restore();
    }
  });

  // Why: a hung or endless agent would hold the caller and keep spending.
  test("it is killed with all it started, at the deadline, at the output limit and on dispose", async () => {
    const timeout = new AbortController();
    const realTimeout = AbortSignal.timeout;
    const clock = spyOn(AbortSignal, "timeout").mockImplementation((ms) =>
      ms === 1_234 ? timeout.signal : realTimeout(ms),
    );
    try {
      for (const reason of ["timeout", "output_limit", "dispose"] as const) {
        const agent = watchedAgent(reason === "output_limit" ? "y\n".repeat(3 * 1024 * 1024) : "");
        const source = sourceFor(reason === "timeout" ? 1_234 : undefined);
        try {
          const pending = source.getIssue(issue);
          await agent.started;
          if (reason === "timeout") timeout.abort(new DOMException("Deadline expired", "TimeoutError"));
          if (reason === "dispose") await source.dispose();
          expect(errorKind(await pending)).toBe(
            { timeout: "timeout", output_limit: "malformed_payload", dispose: "unavailable" }[reason],
          );
          expect(agent.group()).toBeLessThan(0);
          expect(agent.signals).toContainEqual([agent.group(), "SIGKILL"]);
          if (reason === "dispose") expect(errorKind(await source.getIssue(issue))).toBe("unavailable");
        } finally {
          await source.dispose();
          agent.restore();
        }
      }
    } finally {
      clock.mockRestore();
    }
  });
});
