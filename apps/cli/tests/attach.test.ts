import { afterEach, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { createRegistry, environmentBinding } from "../src/index.ts";
import { fakeViewer } from "./attach-launch.ts";
import { api, closeCliFixtures, runRegistry } from "./cli-fixture.ts";

const fixture: { gap: object } = JSON.parse(
  readFileSync(new URL("../../../packages/contracts/fixtures/clients/watch.json", import.meta.url), "utf8"),
);
const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
const projectId = "proj-1";

describe("attach", () => {
  afterEach(closeCliFixtures);

  // Why: the viewer needs the discovered login and optional command read even if the environment changes.
  it("attach keeps the discovery binding when the environment changes", async () => {
    let reads = 0;
    const env = { FACTORY_API_URL: "", FACTORY_TOKEN: "synthetic-viewer" };
    env.FACTORY_API_URL = api((req, res) => {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      if (req.url === "/versions") {
        env.FACTORY_API_URL = "";
        env.FACTORY_TOKEN = "";
        return res.end(JSON.stringify(versions));
      }
      expect(req.headers.authorization).toBe("Bearer synthetic-viewer");
      if (req.url === "/v1/capabilities")
        return res.end(JSON.stringify({ versions, authorizedChoices: [projectId], operations: [] }));
      if (req.url === "/v1/projects/proj-1/capabilities") {
        return res.end(
          JSON.stringify({
            versions,
            projectId,
            name: "demo",
            operations: ["GetRunActivity", "GetRunCommand"],
            channels: [],
          }),
        );
      }
      expect(req.url).toBe("/v1/projects/proj-1/runs/run-1/activity");
      reads++;
      return res.end(JSON.stringify({ ...fixture.gap, phase: "completed", rows: [] }));
    });
    const viewer = fakeViewer();
    const registry = createRegistry(env, { binding: () => environmentBinding(env), spawnViewer: viewer.spawn });
    const { status, stdout, stderr } = await runRegistry(registry, ["--project", projectId, "attach", "run-1"], []);
    const output = stdout + stderr;
    viewer.expectCleaned();
    expect(viewer.commands()).toBe(true);
    expect(output).not.toMatch(/synthetic-viewer|pipeline_ask|future_role/);
    expect(status, output).toBe(0);
    expect(reads).toBe(1);
    expect(output).toMatch(/This run has already ended/);
  });
});
