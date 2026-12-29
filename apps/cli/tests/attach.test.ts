import { expect, onTestFinished, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, globSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import "./ends-with-runner.ts";

const fixture: Record<"gap" | "denial" | "replacement" | "overlap", object> = JSON.parse(
  readFileSync(new URL("../../../packages/contracts/fixtures/clients/watch.json", import.meta.url), "utf8"),
);
const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const projectId = "proj-1";

const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const viewer = /Viewer pid (\d+) root (\S+) cli (\d+)/;
type Scenario =
  | "detach"
  | "replace"
  | "revoke"
  | "unsupported"
  | "death"
  | "stuck"
  | "lost"
  | "race"
  | "binding"
  | "timeout"
  | (typeof signals)[number];

async function attach(scenario: Scenario) {
  let activity = fixture.gap;
  let reads = 0;
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/versions") return res.end(JSON.stringify(versions));
    if (req.headers.authorization !== "Bearer synthetic-viewer") expect.unreachable();
    if (req.url === "/v1/capabilities")
      return res.end(JSON.stringify({ versions, authorizedChoices: [projectId], operations: [] }));
    if (req.url === "/v1/projects/proj-1/capabilities") {
      // Only the stream rediscovers the project after the connector's open checks.
      if (scenario === "race" && reads > 0) activity = fixture.replacement;
      return res.end(
        JSON.stringify({ versions, projectId, name: "demo", operations: ["GetRunActivity"], channels: [] }),
      );
    }
    if (req.url !== "/v1/projects/proj-1/runs/run-1/activity") expect.unreachable();
    reads++;
    if (scenario === "timeout") {
      res.writeHead(404, { "Content-Type": "application/problem+json" });
      return setTimeout(() => res.end(JSON.stringify(fixture.denial)), 900);
    }
    if (scenario === "binding") return res.end(JSON.stringify({ ...fixture.gap, phase: "completed", rows: [] }));
    if (activity === fixture.denial) res.writeHead(404, { "Content-Type": "application/problem+json" });
    res.end(JSON.stringify(activity));
    if (scenario === "race" && activity === fixture.replacement) activity = fixture.denial;
  });
  server.listen(0, "127.0.0.1");
  onTestFinished(() => server.close());
  await once(server, "listening");
  const address = server.address();
  if (!(address && typeof address !== "string")) expect.unreachable();
  const child = spawn(
    "python3",
    [
      "attach-pty.py",
      scenario,
      process.execPath,
      "--import",
      "./attach-launch.ts",
      "../src/main.ts",
      "--project",
      projectId,
      "attach",
      "run-1",
    ],
    {
      cwd: import.meta.dirname,
      env: {
        PATH: process.env.PATH,
        TERM: scenario === "unsupported" ? "dumb" : "xterm-256color",
        CLEAR_LOGIN: scenario === "binding" ? "1" : undefined,
        FACTORY_API_URL: `http://127.0.0.1:${address.port}`,
      },
    },
  );
  let output = "";
  let errors = "";
  let killed = 0;
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  child.stdout.on("data", (chunk) => {
    output += chunk;
    if (activity !== fixture.gap || !output.includes("read_file")) return;
    const [, pid, root, cli] = output.match(viewer) ?? [];
    const tmux = (...args: string[]) => {
      const [socket] = globSync(`${root}/view-*/tmux`);
      if (!socket) expect.unreachable();
      const done = spawnSync("tmux", ["-N", "-S", socket, ...args], { encoding: "utf8" });
      if (done.status !== 0) expect.unreachable();
      return done.stdout;
    };
    if (scenario === "stuck") {
      const server = Number(tmux("display-message", "-p", "#{pid}"));
      if (!(server > 1)) expect.unreachable();
      process.kill(server, "SIGSTOP");
      onTestFinished(() => process.kill(server, "SIGKILL"));
      setTimeout(() => process.kill(Number(cli), "SIGINT"), 300);
    }
    if (scenario === "death" || scenario === "stuck") {
      killed = performance.now();
      process.kill(Number(pid), "SIGKILL");
    }
    if (scenario === "lost") tmux("kill-session", "-t", "view");
    activity = scenario === "revoke" ? fixture.denial : scenario === "replace" ? fixture.replacement : fixture.overlap;
  });
  const [code] = await once(child, "close");
  const waited = performance.now() - killed;
  if (errors !== "") expect.unreachable();
  // A stopped tmux can't give the terminal back.
  if (scenario !== "stuck") expect(code, "the terminal was not released and restored").not.toBe(99);
  const root = output.match(viewer)?.[2];
  if (!root) expect.unreachable(output);
  expect(existsSync(root), root).toBe(false);
  expect(output).not.toMatch(/synthetic-viewer|pipeline_ask|future_role/);
  return { code, output, reads, waited };
}

test("attach keeps the discovery binding when the environment changes", async () => {
  const { code, output, reads } = await attach("binding");
  expect(code, output).toBe(0);
  if (reads !== 1) expect.unreachable();
  expect(output).toMatch(/View closed/);
});

test("attach reports a slow access check before tmux gives up", async () => {
  const { code, output } = await attach("timeout");
  expect(code, output).toBe(1);
  expect(output).toMatch(/request_failed/);
});

for (const signal of signals) {
  test(`attach closes cleanly on ${signal}`, async () => {
    const { code, output } = await attach(signal);
    expect(code, output).toBe(0);
    expect(output).toMatch(/View closed/);
    expect(output).not.toMatch(/Warning:|viewer_unavailable/);
  });
}

test("attach shows a gap and the next turn, hides unfamiliar names and detaches with Ctrl-B d", async () => {
  const { code, output } = await attach("detach");
  expect(code, output).toBe(0);
  expect(output).toMatch(/role=reviewer turn=1/);
  expect(output).toMatch(/status=gap after=1 before=3/);
  expect(output).toMatch(/tool=read_file status=finished call=1/);
  expect(output).toMatch(/role=unknown turn=2/);
  expect(output).toMatch(/Unknown tool/);
  expect(output).toMatch(/View closed/);
});

test("attach refuses an unsupported terminal without showing activity", async () => {
  const { code, reads, output } = await attach("unsupported");
  expect(code, output).toBe(1);
  if (reads !== 0) expect.unreachable();
  expect(output).toMatch(/viewer_unavailable/);
});

// The stream has no prior snapshot during open. Renewal and display must agree on the first attempt.
test("attach refuses a replacement between opening and the first display", async () => {
  const { code, output, reads } = await attach("race");
  if (!(reads >= 3)) expect.unreachable();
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
  test(`attach releases the terminal on ${scenario}`, async () => {
    const { code, output, waited } = await attach(scenario);
    expect(code, output).toBe(1);
    expect(output).toMatch(/read_file/);
    if (!output.includes(refusal)) expect.unreachable(output);
    if (scenario === "death") {
      expect(output).toMatch(/\[\?1049l[\s\S]*viewer_ended/);
      if (!(waited < 2_000)) expect.unreachable(`the full limit passed: ${waited} ms`);
    }
    expect(output).not.toMatch(/Unknown tool/);
  });
}

test("a signal ends the wait for a tmux that no longer answers", async () => {
  const { waited } = await attach("stuck");
  if (!(waited < 2_000)) expect.unreachable(`the full limit passed: ${waited} ms`);
});
