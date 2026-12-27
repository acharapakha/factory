import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { type TestContext, test } from "node:test";

const fixture: Record<"gap" | "denial" | "replacement" | "overlap", object> = JSON.parse(
  readFileSync(new URL("../../../packages/contracts/fixtures/clients/watch.json", import.meta.url), "utf8"),
);
const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const projectId = "proj-1";

async function attach(t: TestContext, scenario: "detach" | "replace" | "revoke" | "unsupported" | "death" | "race") {
  let activity = fixture.gap;
  let reads = 0;
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    if (req.url === "/versions") return res.end(JSON.stringify(versions));
    assert.equal(req.headers.authorization, "Bearer synthetic-viewer");
    if (req.url === "/v1/capabilities")
      return res.end(JSON.stringify({ versions, authorizedChoices: [projectId], operations: [] }));
    if (req.url === "/v1/projects/proj-1/capabilities")
      return res.end(
        JSON.stringify({ versions, projectId, name: "demo", operations: ["GetRunActivity"], channels: [] }),
      );
    assert.equal(req.url, "/v1/projects/proj-1/runs/run-1/activity");
    reads++;
    if (activity === fixture.denial) res.writeHead(404, { "Content-Type": "application/problem+json" });
    res.end(JSON.stringify(activity));
    if (scenario === "race") activity = fixture.replacement;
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
        FACTORY_API_URL: `http://127.0.0.1:${address.port}`,
      },
    },
  );
  let output = "";
  let errors = "";
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  child.stdout.on("data", (chunk) => {
    output += chunk;
    if (activity !== fixture.gap || !output.includes("read_file")) return;
    if (scenario === "death") process.kill(Number(output.match(/Viewer pid (\d+)/)?.[1]), "SIGKILL");
    activity = scenario === "revoke" ? fixture.denial : scenario === "replace" ? fixture.replacement : fixture.overlap;
  });
  const [code] = await once(child, "close");
  assert.equal(errors, "");
  assert.notEqual(code, 99, "the terminal was not released and restored");
  assert.match(output, /Viewer pid \d+/);
  assert.doesNotMatch(output, /synthetic-viewer|pipeline_ask|researcher/);
  return { code, output, reads };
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
  const { code, output } = await attach(t, "race");
  assert.equal(code, 1, output);
  assert.match(output, /attempt_superseded/);
  assert.doesNotMatch(output, /read_file|provisioning/);
});

for (const [scenario, refusal] of [
  ["revoke", "access_denied"],
  ["replace", "attempt_superseded"],
  ["death", "viewer_unavailable"],
] as const) {
  test(`attach releases the terminal on ${scenario}`, async (t) => {
    const { code, output } = await attach(t, scenario);
    assert.equal(code, 1, output);
    assert.match(output, /read_file/);
    assert.ok(output.includes(refusal), output);
    assert.doesNotMatch(output, /Unknown tool/);
  });
}
