import { expect, onTestFinished, test } from "bun:test";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { factoryEnvironment } from "./terminal-fixture.ts";

test("settings lists origins, explains one override and gives one sentence for an unknown key", async () => {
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
  onTestFinished(() => server.close());
  const address = server.address();
  if (!(address && typeof address !== "string")) expect.unreachable();
  const env = await factoryEnvironment(`http://127.0.0.1:${address.port}`);
  const main = fileURLToPath(new URL("../src/main.ts", import.meta.url));
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [main, "settings", ...args], { env });

  if ((await run()).stdout !== 'item.history_soft_limit = 100 (project)\nruntime.resolve_at = "stage" (installation)\n')
    expect.unreachable();
  expect((await run(key)).stdout).toMatch(/Overrode 200 \(installation\)/);
  if ((await run("unknown.key")).stdout !== 'No setting named "unknown.key".\n') expect.unreachable();
});
