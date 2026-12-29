import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { factoryEnvironment } from "./terminal-fixture.ts";

test("settings lists origins, explains one override and gives one sentence for an unknown key", async (t) => {
  const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
  const operations = ["GetEffectiveSettings"];
  const projectId = "proj-1";
  const key = "item.history_soft_limit";
  const setting = { key, value: 100, origin: "project" };
  const detail = { ...setting, overridden: [{ value: 200, origin: "installation" }] };
  const other = { key: "runtime.resolve_at", value: "stage", origin: "installation" };
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const selected = url.searchParams.get("key");
    const data =
      url.pathname === "/versions"
        ? versions
        : url.pathname === "/v1/capabilities"
          ? { versions, authorizedChoices: [projectId], operations: [] }
          : url.pathname === "/v1/projects/proj-1/capabilities"
            ? { projectId, name: "example", versions, operations, channels: [] }
            : { projectId, settings: selected === null ? [setting, other] : selected === key ? [detail] : [] };
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(data));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const env = await factoryEnvironment(t, `http://127.0.0.1:${address.port}`);
  const main = fileURLToPath(new URL("../src/main.ts", import.meta.url));
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [main, "settings", ...args], { env });

  assert.equal(
    (await run()).stdout,
    'item.history_soft_limit = 100 (project)\nruntime.resolve_at = "stage" (installation)\n',
  );
  assert.match((await run(key)).stdout, /Overrode 200 \(installation\)/);
  assert.equal((await run("unknown.key")).stdout, 'No setting named "unknown.key".\n');
});
