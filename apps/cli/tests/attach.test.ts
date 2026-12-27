import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, globSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { type TestContext, test } from "node:test";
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

async function attach(t: TestContext, scenario: Scenario) {
  let activity = fixture.gap;
  let reads = 0;
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/versions") return res.end(JSON.stringify(versions));
    assert.equal(req.headers.authorization, "Bearer synthetic-viewer");
    if (req.url === "/v1/capabilities")
      return res.end(JSON.stringify({ versions, authorizedChoices: [projectId], operations: [] }));
    if (req.url === "/v1/projects/proj-1/capabilities") {
      // Only the stream rediscovers the project after the connector's open checks.
      if (scenario === "race" && reads > 0) activity = fixture.replacement;
      return res.end(
        JSON.stringify({ versions, projectId, name: "demo", operations: ["GetRunActivity"], channels: [] }),
      );
    }
    assert.equal(req.url, "/v1/projects/proj-1/runs/run-1/activity");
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
  t.after(() => server.close());
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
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
      assert.ok(socket);
      const done = spawnSync("tmux", ["-N", "-S", socket, ...args], { encoding: "utf8" });
      assert.equal(done.status, 0);
      return done.stdout;
    };
    if (scenario === "stuck") {
      const server = Number(tmux("display-message", "-p", "#{pid}"));
      assert.ok(server > 1);
      process.kill(server, "SIGSTOP");
      t.after(() => process.kill(server, "SIGKILL"));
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
  assert.equal(errors, "");
  // A stopped tmux can't give the terminal back.
  if (scenario !== "stuck") assert.notEqual(code, 99, "the terminal was not released and restored");
  const root = output.match(viewer)?.[2];
  assert.ok(root, output);
  assert.equal(existsSync(root), false, root);
  assert.doesNotMatch(output, /synthetic-viewer|pipeline_ask|future_role/);
  return { code, output, reads, waited };
}

test("attach keeps the discovery binding when the environment changes", async (t) => {
  const { code, output, reads } = await attach(t, "binding");
  assert.equal(code, 0, output);
  assert.equal(reads, 1);
  assert.match(output, /View closed/);
});

test("attach reports a slow access check before tmux gives up", async (t) => {
  const { code, output } = await attach(t, "timeout");
  assert.equal(code, 1, output);
  assert.match(output, /request_failed/);
});

for (const signal of signals) {
  test(`attach closes cleanly on ${signal}`, async (t) => {
    const { code, output } = await attach(t, signal);
    assert.equal(code, 0, output);
    assert.match(output, /View closed/);
    assert.doesNotMatch(output, /Warning:|viewer_unavailable/);
  });
}

test("attach shows a gap and the next turn, hides unfamiliar names and detaches with Ctrl-B d", async (t) => {
  const { code, output } = await attach(t, "detach");
  assert.equal(code, 0, output);
  assert.match(output, /role=reviewer turn=1/);
  assert.match(output, /status=gap after=1 before=3/);
  assert.match(output, /tool=read_file status=finished call=1/);
  assert.match(output, /role=unknown turn=2/);
  assert.match(output, /Unknown tool/);
  assert.match(output, /View closed/);
});

test("attach refuses an unsupported terminal without showing activity", async (t) => {
  const { code, reads, output } = await attach(t, "unsupported");
  assert.equal(code, 1, output);
  assert.equal(reads, 0);
  assert.match(output, /viewer_unavailable/);
});

// The stream has no prior snapshot during open. Renewal and display must agree on the first attempt.
test("attach refuses a replacement between opening and the first display", async (t) => {
  const { code, output, reads } = await attach(t, "race");
  assert.ok(reads >= 3);
  assert.equal(code, 1, output);
  assert.match(output, /attempt_superseded/);
  assert.doesNotMatch(output, /read_file|provisioning/);
});

for (const [scenario, refusal] of [
  ["revoke", "access_denied"],
  ["replace", "attempt_superseded"],
  ["death", "viewer_ended"],
  ["lost", "viewer_ended"],
] as const) {
  test(`attach releases the terminal on ${scenario}`, async (t) => {
    const { code, output, waited } = await attach(t, scenario);
    assert.equal(code, 1, output);
    assert.match(output, /read_file/);
    assert.ok(output.includes(refusal), output);
    if (scenario === "death") {
      assert.match(output, /\[\?1049l[\s\S]*viewer_ended/);
      assert.ok(waited < 2_000, `the full limit passed: ${waited} ms`);
    }
    assert.doesNotMatch(output, /Unknown tool/);
  });
}

test("a signal ends the wait for a tmux that no longer answers", async (t) => {
  const { waited } = await attach(t, "stuck");
  assert.ok(waited < 2_000, `the full limit passed: ${waited} ms`);
});
