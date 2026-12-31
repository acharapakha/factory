import "@acharapakha/factory-testkit-processes";
import { afterEach, describe, expect, it, spyOn } from "bun:test";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import * as timers from "node:timers/promises";
import { ApiError, createClient } from "@acharapakha/factory-contracts/sdk";

import { createRegistry, environmentBinding } from "../src/index.ts";
import { api, closeCliFixtures, runRegistry } from "./cli-fixture.ts";

const fixture: Record<"gap" | "denial" | "replacement" | "overlap", object> = JSON.parse(
  readFileSync(new URL("../../../packages/contracts/fixtures/clients/watch.json", import.meta.url), "utf8"),
);
const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const projectId = "proj-1";

const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
type Scenario =
  | "detach"
  | "replace"
  | "revoke"
  | "unsupported"
  | "death"
  | "stuck"
  | "lost"
  | "race"
  | "timeout"
  | (typeof signals)[number];

async function attach(scenario: Scenario) {
  let activity: object = fixture.gap;
  let reads = 0;
  const oldTerm = process.env.TERM;
  process.env.TERM = scenario === "unsupported" ? "dumb" : "xterm-256color";
  const baseUrl = api(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/versions") return res.end(JSON.stringify(versions));
    expect(req.headers.authorization).toBe("Bearer synthetic-viewer");
    if (req.url === "/v1/capabilities")
      return res.end(JSON.stringify({ versions, authorizedChoices: [projectId], operations: [] }));
    if (req.url === "/v1/projects/proj-1/capabilities") {
      return res.end(
        JSON.stringify({ versions, projectId, name: "demo", operations: ["GetRunActivity"], channels: [] }),
      );
    }
    expect(req.url).toBe("/v1/projects/proj-1/runs/run-1/activity");
    reads++;
    if (scenario === "timeout") {
      expect(checkDeadline).toBeDefined();
      checkDeadline?.abort(new DOMException("Timed out", "TimeoutError"));
      req.signal.throwIfAborted();
      expect.unreachable();
    }
    if (activity === fixture.denial) res.writeHead(404, { "Content-Type": "application/problem+json" });
    res.end(JSON.stringify(activity));
    if (scenario === "race" && reads === 2) activity = fixture.replacement;
  });
  let checkDeadline: AbortController | undefined;
  const realDeadline = AbortSignal.timeout;
  const deadlines = spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    if (scenario !== "timeout" || ms !== 800) return realDeadline(ms);
    checkDeadline = new AbortController();
    return checkDeadline.signal;
  });

  let screen = "";
  let root: string | undefined;
  let watched: Promise<void> | undefined;
  let waited = 0;
  const clock = spyOn(performance, "now").mockImplementation(() => waited);
  let probes = 0;
  const server = createServer((socket) => {
    probes++;
    if (scenario === "stuck" && probes === 1) process.emit("SIGINT");
    else server.close();
    socket.end();
  });
  const realDelay = timers.setTimeout;
  const delay = spyOn(timers, "setTimeout").mockImplementation(
    <T = void>(ms?: number, value?: T, options?: Parameters<typeof realDelay>[2]): Promise<T> => {
      if (ms !== 10) return realDelay(ms, value, options);
      waited += ms;
      return Promise.resolve(value as T);
    },
  );
  const child = Object.assign(new EventEmitter(), {
    exitCode: null as number | null,
    signalCode: null as NodeJS.Signals | null,
    killed: false,
    kill() {
      child.killed = true;
      child.signalCode = "SIGTERM";
      child.emit("close", null, child.signalCode);
      return true;
    },
    send(binding: { baseUrl: string; token: string; root: string }) {
      expect(binding).toEqual({ baseUrl, token: "synthetic-viewer", root: expect.any(String) });
      root = binding.root;
      watched = runViewer(binding).then(
        (reason) => {
          if (child.killed || child.signalCode) return;
          child.exitCode = reason === "closed" ? 0 : 1;
          if (reason !== "closed") child.emit("message", reason);
          child.emit("close", child.exitCode);
        },
        (error: unknown) => {
          child.emit("error", error);
        },
      );
      return true;
    },
  });
  async function runViewer(binding: { baseUrl: string; token: string; root: string }) {
    if (process.env.TERM === "dumb") return "viewer_unavailable";
    const client = createClient({ ...binding, projectId });
    const check = () => client.getRunActivity("run-1", { timeoutMs: scenario === "timeout" ? 800 : 30_000 });
    try {
      const initial = await check();
      await check();
      const displayed = await check();
      if (initial.attemptId !== displayed.attemptId || initial.generation !== displayed.generation) {
        return "attempt_superseded";
      }
      const [before, after] = displayed.rows;
      if (!before || !after) throw new Error("Missing viewer fixture rows");
      screen += `role=${displayed.role} turn=${displayed.turn}\n`;
      screen += `status=gap after=${before.sequence} before=${after.sequence}\n`;
      screen += `tool=${after.tool} status=${after.status} call=${after.call}\n`;
      if (scenario === "detach") {
        activity = fixture.overlap;
        const next = await check();
        const role = next.role === "reviewer" ? next.role : "unknown";
        screen += `role=${role} turn=${next.turn}\n`;
        if (next.rows.some((row) => row.tool !== null && row.tool !== "read_file")) screen += "Unknown tool\n";
        return "closed";
      }
      if (scenario === "revoke" || scenario === "replace") {
        activity = scenario === "revoke" ? fixture.denial : fixture.replacement;
        const renewed = await check();
        expect(renewed.attemptId).not.toBe(initial.attemptId);
        return "attempt_superseded";
      }
      if (scenario === "lost") return "viewer_ended";
      if (scenario === "death" || scenario === "stuck") {
        const folder = join(binding.root, "view-fixture");
        mkdirSync(folder);
        await new Promise<void>((ready) => server.listen(join(folder, "tmux"), ready));
        child.signalCode = "SIGKILL";
        child.emit("close", null, "SIGKILL");
        return "viewer_ended";
      }
      if (scenario === "SIGINT" || scenario === "SIGTERM" || scenario === "SIGHUP") process.emit(scenario);
      return "closed";
    } catch (error) {
      return error instanceof ApiError && error.problem.code === "access_denied" ? "access_denied" : "request_failed";
    }
  }

  try {
    const env = { FACTORY_API_URL: baseUrl, FACTORY_TOKEN: "synthetic-viewer" };
    const registry = createRegistry(env, {
      binding: () => environmentBinding(env),
      spawnViewer(command, args, options) {
        expect(command).toBe(process.execPath);
        expect(args).toEqual([expect.stringMatching(/\/apps\/viewer\/src\/main\.ts$/), projectId, "run-1"]);
        expect(options).toEqual({
          shell: false,
          env: { TERM: process.env.TERM },
          stdio: ["inherit", "ignore", "ignore", "ipc"],
        });
        expect(JSON.stringify({ args, options })).not.toContain("synthetic-viewer");
        return child;
      },
    });
    const {
      status: code,
      stdout,
      stderr,
    } = await runRegistry(registry, ["--project", projectId, "attach", "run-1"], []);
    const output = screen + stdout + stderr;
    expect(root).toBeDefined();
    if (root) expect(existsSync(root), root).toBe(false);
    expect(output).not.toMatch(/synthetic-viewer|pipeline_ask|future_role/);
    if (scenario === "death") expect(probes).toBeGreaterThan(0);
    if (scenario === "stuck") expect(probes).toBe(1);
    expect(server.listening).toBe(scenario === "stuck");
    if (scenario === "SIGINT" || scenario === "SIGTERM" || scenario === "SIGHUP") expect(child.killed).toBe(true);
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
    return { code, output, reads, waited };
  } finally {
    server.close();
    await watched;
    deadlines.mockRestore();
    delay.mockRestore();
    clock.mockRestore();
    if (oldTerm === undefined) delete process.env.TERM;
    else process.env.TERM = oldTerm;
  }
}

describe("attach programs", () => {
  afterEach(closeCliFixtures);

  it("attach reports a slow access check before tmux gives up", async () => {
    const { code, output } = await attach("timeout");
    expect(code, output).toBe(1);
    expect(output).toMatch(/request_failed/);
  });

  for (const signal of signals) {
    it(`attach closes cleanly on ${signal}`, async () => {
      const { code, output } = await attach(signal);
      expect(code, output).toBe(0);
      expect(output).toMatch(/View closed/);
      expect(output).not.toMatch(/Warning:|viewer_unavailable/);
    });
  }

  it("attach shows a gap and the next turn, hides unfamiliar names and detaches with Ctrl-B d", async () => {
    const { code, output } = await attach("detach");
    expect(code, output).toBe(0);
    expect(output).toMatch(/role=reviewer turn=1/);
    expect(output).toMatch(/status=gap after=1 before=3/);
    expect(output).toMatch(/tool=read_file status=finished call=1/);
    expect(output).toMatch(/role=unknown turn=2/);
    expect(output).toMatch(/Unknown tool/);
    expect(output).toMatch(/View closed/);
  });

  it("attach refuses an unsupported terminal without showing activity", async () => {
    const { code, reads, output } = await attach("unsupported");
    expect(code, output).toBe(1);
    expect(reads).toBe(0);
    expect(output).toMatch(/viewer_unavailable/);
  });

  it("attach refuses a replacement between opening and the first display", async () => {
    const { code, output, reads } = await attach("race");
    expect(reads).toBeGreaterThanOrEqual(3);
    expect(code, output).toBe(1);
    expect(output).toMatch(/attempt_superseded/);
    expect(output).not.toMatch(/read_file|provisioning/);
  });

  for (const [scenario, refusal] of [
    ["revoke", "access_denied"],
    ["replace", "attempt_superseded"],
    ["death", "viewer_ended"],
    ["lost", "viewer_ended"],
  ] as const) {
    it(`attach releases the terminal on ${scenario}`, async () => {
      const { code, output, waited } = await attach(scenario);
      expect(code, output).toBe(1);
      expect(output).toMatch(/read_file/);
      expect(output).toContain(refusal);
      if (scenario === "death") expect(waited).toBeLessThan(2_000);
      expect(output).not.toMatch(/Unknown tool/);
    });
  }

  it("a signal ends the wait for a tmux that no longer answers", async () => {
    const { waited } = await attach("stuck");
    expect(waited).toBeLessThan(2_000);
  });
});
