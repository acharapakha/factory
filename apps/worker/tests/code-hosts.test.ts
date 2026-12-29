import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

test("the project's code-host connector picks the entry that reads the repository", () => {
  const choose = `
    import { chooseCodeHost, codeHosts } from "./src/bindings/code-hosts.ts";
    const second = {
      id: "connector-second",
      place: () => ({ repo: { owner: "second", name: "shop" } }),
      open: ({ repo }) => "opened " + repo.owner,
      readGuide: ({ repo }) => "guide " + repo.owner,
    };
    const repository = { codeHostInstanceId: "github:gh:github.com:octo", externalRepoId: "example:shop" };
    const hosts = [...codeHosts, second];
    const bind = (connector, connectorInstanceId = repository.codeHostInstanceId) =>
      ({ port: "code-host", connector, connectorInstanceId });
    const chosen = (connectors, changed) => {
      try {
        return chooseCodeHost({ connectors }, { ...repository, ...changed }, hosts).place;
      } catch (error) {
        return error.message;
      }
    };
    const use = chooseCodeHost({ connectors: [bind("connector-second")] }, repository, hosts);
    console.log(JSON.stringify([
      chosen([bind("connector-github")]),
      chosen([bind("connector-second")]),
      chosen([bind("connector-other")]),
      chosen([bind("connector-github")], { externalRepoId: "shop" }),
      chosen([bind("connector-github", "another"), bind("connector-other")]),
      chosen([bind("connector-github", "another")]),
      use.open(),
      use.readGuide(),
    ]));
  `;
  const { stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", choose], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  });
  assert.deepEqual(
    JSON.parse(stdout || "null"),
    [
      { hostname: "github.com", account: "octo", repo: { owner: "example", name: "shop" } },
      { repo: { owner: "second", name: "shop" } },
      "This worker has no code host for the connector connector-other",
      "The connector connector-github can't read the repository's IDs",
      "This worker has no code host for the connector connector-other",
      "The project's configuration has no code host for its repository",
      "opened second",
      "guide second",
    ],
    stderr,
  );
});
