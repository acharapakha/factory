import { afterEach, describe, expect, it } from "bun:test";
import { cli, closeCliFixtures, factoryEnvironment, api as fakeApi } from "./cli-fixture.ts";

describe("settings", () => {
  afterEach(closeCliFixtures);

  // Why: The effective value alone does not tell the owner where to change a setting.
  it("settings lists origins, explains one override and gives one sentence for an unknown key", async () => {
    const versions = { bootstrap: 1, families: [{ family: "public", majors: [1], current: 1, deprecated: [] }] };
    const operations = ["GetEffectiveSettings"];
    const projectId = "proj-1";
    const key = "item.history_soft_limit";
    const setting = { key, value: 100, origin: "project" };
    const detail = { ...setting, overridden: [{ value: 200, origin: "installation" }] };
    const other = { key: "runtime.resolve_at", value: "stage", origin: "installation" };
    const baseUrl = fakeApi((request, response) => {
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
    const env = await factoryEnvironment(baseUrl);
    const run = (...args: string[]) => cli(env, ["settings", ...args]);

    if (
      (await run()).stdout !== 'item.history_soft_limit = 100 (project)\nruntime.resolve_at = "stage" (installation)\n'
    )
      expect.unreachable();
    expect((await run(key)).stdout).toMatch(/Overrode 200 \(installation\)/);
    if ((await run("unknown.key")).stdout !== 'No setting named "unknown.key".\n') expect.unreachable();
  });
});
