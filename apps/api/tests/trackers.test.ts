import { expect, onTestFinished, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("Linear discovers the installed plugin and honors its explicit setting", () => {
  const home = mkdtempSync(join(tmpdir(), "tracker-settings-"));
  onTestFinished(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, "bin");
  mkdirSync(bin);
  const claude = join(bin, "claude");
  writeFileSync(claude, "", { mode: 0o700 });
  const plugin = join(home, ".claude/plugins/synced/marketplace/plugin");
  mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
  writeFileSync(join(plugin, ".mcp.json"), '{"mcpServers":{"linear":{"url":"https://mcp.linear.app/mcp"}}}');
  writeFileSync(join(plugin, ".claude-plugin/plugin.json"), '{"name":"plugin"}');

  const found = answers(
    `
    import { trackers, trackerNamed } from "./src/bindings/trackers.ts";
    const [, home, bin] = process.argv;
    const env = { HOME: home, PATH: bin };
    const entry = trackerNamed(trackers(env), "connector-linear");
    console.log(JSON.stringify([
      entry.requirements(env),
      entry.requirements({ ...env, FACTORY_LINEAR_PLUGIN: "/chosen" }),
    ]));
  `,
    home,
    bin,
  );
  expect(found).toStrictEqual([
    { env: { FACTORY_CLAUDE_PROGRAM: claude, FACTORY_LINEAR_PLUGIN: plugin } },
    { env: { FACTORY_CLAUDE_PROGRAM: claude, FACTORY_LINEAR_PLUGIN: "/chosen" } },
  ]);
});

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
  expect(found).toStrictEqual({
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
  expect(lines).toStrictEqual([
    "The tracker of down could not be checked at the start.\n",
    "No tickets for other. The factory has no ticket tracker with the name connector-other.\n",
  ]);
});

test("a project file may name each connector of the list, and another name is refused with it", () => {
  const folder = mkdtempSync(join(tmpdir(), "trackers-"));
  onTestFinished(() => rmSync(folder, { recursive: true }));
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
  expect(said).toStrictEqual([
    "The project file is well formed.",
    "The project file is well formed.",
    "The factory has no ticket tracker with the name connector-other.",
    "The factory has no code host with the name connector-other.",
    "The factory has no ticket tracker with the name connector-other.",
    "The factory has no code host with the name connector-other.",
    [],
  ]);
});

test("a folder of tickets takes a name of letters and digits, its name as team, and the folder itself", () => {
  const data = mkdtempSync(join(tmpdir(), "trackers-"));
  onTestFinished(() => rmSync(data, { recursive: true }));
  mkdirSync(join(data, "tickets/notes"), { recursive: true });
  mkdirSync(join(data, "tickets/TASK"), { recursive: true });
  const project = readFileSync(new URL("../../../deploy/local/project.example.yaml", import.meta.url), "utf8")
    .replace("<uuid>", crypto.randomUUID())
    .replace("connector-linear", "connector-tickets-folder")
    .replace("<owner>:<repository>", "octo:widget")
    .replaceAll(/<account[^>]*>/g, "octo");
  const files = ["notes", "my-notes"].map((name) => {
    const file = join(data, `${name}.yaml`);
    writeFileSync(
      file,
      project
        .replace("<team ID>", name)
        .replace("linear:agent:<organization ID>:<organization name>", `folder:${name}`),
    );
    return file;
  });
  const [names, refused, checked, ...said] = answers(
    `
    import { projectCommand, setupMessage } from "./src/bindings/projects.ts";
    import { trackerNamed, trackers } from "./src/bindings/trackers.ts";
    const [, data, ...files] = process.argv;
    const entry = trackerNamed(trackers({ FACTORY_DATA_ROOT: data }), "connector-tickets-folder");
    const open = entry.connect();
    const ask = async (name, team) => {
      const reader = open({ connectorInstanceId: "folder:" + name, allowedTeamIds: [team] });
      if (!reader) return entry.advice();
      const health = await reader.health();
      return health.status === "ok" ? "ok" : entry.advice(health.reason);
    };
    const names = [
      "folder:NOTES",
      "folder:notes",
      "folder:Notes16789012345",
      "folder:my-notes",
      "folder:my_notes",
      "folder:1notes",
      "folder:abcdefghijklmnopq",
      "folder:../X",
      "linear:agent:a:b",
    ];
    const checked = [];
    for (const file of files) checked.push(await projectCommand(["check", file]).catch(setupMessage));
    console.log(JSON.stringify([
      names.filter((id) => entry.refuseId(id) === undefined),
      [...new Set(names.flatMap((id) => entry.refuseId(id) ?? []))],
      checked,
      await ask("notes", "notes"),
      await ask("notes", "NOTES"),
      await ask("TASK", "TASK"),
      await ask("TASK", "OTHER"),
      await ask("GONE", "GONE"),
    ]));
  `,
    data,
    ...files,
  );
  const sentence =
    "The folder of tickets needs connectorInstanceId folder:<name>, with a name of at most 16 letters " +
    "and digits that begins with a letter, such as folder:notes.";
  expect(names).toStrictEqual(["folder:NOTES", "folder:notes", "folder:Notes16789012345"]);
  expect(refused).toStrictEqual([sentence]);
  expect(checked).toStrictEqual(["The project file is well formed.", sentence]);
  expect(said).toStrictEqual([
    "ok",
    "Put the name of the tickets folder into allowedTeamIds, such as [NOTES] for folder:NOTES.",
    "ok",
    "Put the name of the tickets folder into allowedTeamIds, such as [NOTES] for folder:NOTES.",
    `Make the folder ${join(data, "tickets/GONE")} for the tickets, and not as a link.`,
  ]);
});
