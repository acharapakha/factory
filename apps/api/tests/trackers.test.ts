import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

/** Runs a module in the app's folder and gives the JSON that it prints. */
function answers(code: string, ...args: string[]) {
  const node = ["--experimental-test-module-mocks", "--no-warnings", "--input-type=module", "--eval"];
  const printed = execFileSync(process.execPath, [...node, code, ...args], {
    cwd: new URL("../", import.meta.url),
    env: {},
    encoding: "utf8",
    timeout: PROGRAM_LIMIT_MS,
  });
  return JSON.parse(printed);
}

// Linear stands first and would open for any name, so a wrong choice shows.
const list = `
  const opened = [];
  const entry = (id, title) => ({ id, title, connect: () => ({ connectorInstanceId, allowedTeamIds }) => {
    opened.push(title);
    const read = async (key) => title + " " + key + " " + connectorInstanceId + " " + allowedTeamIds;
    return { getIssue: read, health: async () => ({ status: "ok" }) };
  } });
  const list = [entry("connector-linear", "Linear"), entry("connector-second", "Second")];
`;

test("the connector's name decides which tracker reads a project's tickets", () => {
  const found = answers(`
    import { mock } from "node:test";
    import * as database from "@acharapakha/factory-platform-db";
    ${list}
    let connector;
    mock.module("@acharapakha/factory-platform-db", { exports: { ...database, readProjectSetup: async () => ({
      digest: connector,
      snapshot: { values: { "project.bindings.{role}": {}, "item.history_soft_limit": 1 } },
      setup: { allowedTeamIds: ["team"], configuration: { connectors: [
        { port: "work-source", connector, connectorInstanceId: "linear:agent:org:address" },
      ] } },
    }) } });
    const { projectSource } = await import("./src/bindings/project-source.ts");
    const source = await projectSource(list, {}, { FACTORY_INSTANCE_ID: "local" });
    const tickets = [];
    // The same project names another tracker each time.
    for (connector of ["connector-linear", "connector-second", "connector-other"])
      tickets.push((await (await source({ projectId: "one" }))?.reader.getIssue("1")) ?? null);
    console.log(JSON.stringify({ tickets, opened }));
  `);
  assert.deepEqual(found, {
    tickets: ["Linear 1 linear:agent:org:address team", "Second 1 linear:agent:org:address team", null],
    opened: ["Linear", "Second"],
  });
});

// Why: the API waits for its database. A check at the start must not end it before that.
test("a project that can't be read at the start doesn't stop the start, and a missing tracker is named", () => {
  const lines = answers(`
    import { mock } from "node:test";
    import * as database from "@acharapakha/factory-platform-db";
    ${list}
    mock.module("@acharapakha/factory-platform-db", { exports: { ...database, readProjectSetup: async () => ({
      setup: { configuration: { connectors: [{ port: "work-source", connector: "connector-other" }] } },
    }) } });
    const { checkTrackers } = await import("./src/bindings/trackers.ts");
    const lines = [];
    process.stderr.write = (line) => lines.push(line);
    const resolveScope = async (_caller, projectId) => {
      if (projectId === "down") throw new Error("connection refused");
      return { ok: true, value: {} };
    };
    await checkTrackers(list, { resolveScope }, { FACTORY_INSTANCE_ID: "local" }, ["down", "other"]);
    console.log(JSON.stringify(lines));
  `);
  assert.deepEqual(lines, [
    "The tracker of down could not be checked at the start.\n",
    "No tickets for other. The factory has no ticket tracker with the name connector-other.\n",
  ]);
});

test("a project file may name each connector of the list, and another name is refused with it", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "trackers-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const text = readFileSync(new URL("../../../deploy/local/project.example.yaml", import.meta.url), "utf8")
    .replace("<uuid>", crypto.randomUUID())
    .replace("<organization ID>:<organization name>", "0b1c:example")
    .replace("<owner>:<repository>", "octo:widget")
    .replaceAll(/<account[^>]*>/g, "octo")
    .replaceAll(/<[^>]+>/g, "value");
  const unused = (port: string, connector: string) => `    - port: ${port}
      connector: ${connector}
      slot: second
      requiredCapabilities: []
      connectorInstanceId: second:${port}
      enrollmentGeneration: 1
      configDigest: sha256:${"0".repeat(64)}
`;
  const files = [
    text,
    text.replace("connector-linear", "connector-second"),
    text.replace("connector-linear", "connector-other"),
    text.replace("connector-github", "connector-other"),
    // Nothing uses these two, but after the first ticket the file could not be changed any more.
    text.replace("  profileImports:", `${unused("work-source", "connector-other")}  profileImports:`),
    text.replace("  profileImports:", `${unused("code-host", "connector-other")}  profileImports:`),
  ].map((content, index) => {
    const file = join(folder, `${index}.yaml`);
    writeFileSync(file, content);
    return file;
  });
  const said = answers(
    `
    import { projectCommand, setupMessage } from "./src/bindings/projects.ts";
    ${list}
    const said = [];
    for (const file of process.argv.slice(1))
      said.push(await projectCommand(["check", file], {}, { trackers: list }).catch(setupMessage));
    console.log(JSON.stringify([...said, opened]));
  `,
    ...files,
  );
  assert.deepEqual(said, [
    "The project file is well formed.",
    "The project file is well formed.",
    "The factory has no ticket tracker with the name connector-other.",
    "The factory has no code host with the name connector-other.",
    "The factory has no ticket tracker with the name connector-other.",
    "The factory has no code host with the name connector-other.",
    [],
  ]);
});
