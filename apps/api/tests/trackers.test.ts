import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateProjectId } from "@acharapakha/factory-contracts";
import * as database from "@acharapakha/factory-platform-db";
import { projectSource } from "../src/bindings/project-source.ts";
import { projectCommand, setupMessage } from "../src/bindings/projects.ts";
import {
  checkTrackers,
  loadTrackers,
  noTracker,
  type TrackerEntry,
  trackerNamed,
  trackers,
} from "../src/bindings/trackers.ts";

const projectId = (id: string) => {
  if (!validateProjectId(id)) throw new Error("Invalid project ID");
  return id;
};

let connector: string;
const originalDatabase = { ...database };
mock.module("@acharapakha/factory-platform-db", () => ({
  ...originalDatabase,
  readProjectSetup: async () => ({
    digest: connector,
    snapshot: { values: { "project.bindings.{role}": {}, "item.history_soft_limit": 1 } },
    setup: {
      allowedTeamIds: ["team"],
      configuration: {
        connectors: [{ port: "work-source", connector, connectorInstanceId: "linear:agent:org:address" }],
      },
    },
  }),
}));

// Linear stands first and would open for any name, so a wrong choice shows.
function trackerList() {
  const opened: string[] = [];
  const entry = (id: string, title: string): TrackerEntry => ({
    id,
    title,
    connect:
      () =>
      ({ connectorInstanceId, allowedTeamIds }) => {
        opened.push(title);
        return {
          getIssue: async (ref) => ({
            ok: false,
            error: {
              kind: "unavailable",
              statusCode: null,
              reason: `${title} ${ref.kind === "id" ? ref.id : ref.identifier} ${connectorInstanceId} ${allowedTeamIds}`,
            },
          }),
          health: async () => ({ status: "ok", workspaceId: "test", actorId: "test", actorKind: "service" }),
          listQueue: async () => ({
            ok: true,
            value: { tickets: [], complete: true, backlog: { count: 0, complete: true } },
          }),
        };
      },
  });
  return { list: [entry("connector-linear", "Linear"), entry("connector-second", "Second")], opened };
}

describe("trackers", () => {
  // Why: A qualified search needs one owner for a case-insensitive title, including across reloads.
  it("leaves out invalid or taken tracker titles", async () => {
    const env = { FACTORY_OWN_ROOT: tmpdir() };
    const load = (titles: Record<string, string>, previous?: readonly TrackerEntry[]) =>
      loadTrackers(env, previous, async (_root, _kind, _builtIn, parse) => ({
        entries: Object.entries(titles).flatMap(([id, title]) => parse({ id, title, open() {} }) ?? []),
        problems: new Map(),
      }));
    const initial = await load({
      "connector-clash": "lInEaR",
      "connector-own": "My tracker",
      "connector-later": "MY TRACKER",
      "connector-invalid": "My: tracker",
    });
    expect(initial.map(({ title }) => title)).toEqual(["Linear", "The folder of tickets", "My tracker"]);
    for (const id of ["connector-clash", "connector-later"])
      expect(noTracker(id, initial)).toBe(`Own connector ${id} uses a tracker title that is already taken.`);
    expect(noTracker("connector-invalid", initial)).toBe(
      "Own connector connector-invalid has an invalid tracker title.",
    );
    const reloaded = await load({ "connector-reloaded": "my tracker" }, initial);
    expect([...reloaded]).toEqual([...initial]);
    expect(noTracker("connector-reloaded", reloaded)).toBe(
      "Own connector connector-reloaded uses a tracker title that is already taken.",
    );
  });

  describe("with home", () => {
    const makeFixture = () => mkdtempSync(join(tmpdir(), "tracker-settings-"));
    let home: Awaited<ReturnType<typeof makeFixture>>;
    let closeFixture: (() => unknown) | undefined;
    beforeEach(() => {
      home = makeFixture();
      closeFixture = () => rmSync(home, { recursive: true, force: true });
    });
    afterEach(async () => {
      const close = closeFixture;
      closeFixture = undefined;
      await close?.();
    });

    it("Linear discovers the installed plugin and honors its explicit setting", () => {
      const bin = join(home, "bin");
      mkdirSync(bin);
      const claude = join(bin, "claude");
      writeFileSync(claude, "", { mode: 0o700 });
      const plugin = join(home, ".claude/plugins/synced/marketplace/plugin");
      mkdirSync(join(plugin, ".claude-plugin"), { recursive: true });
      writeFileSync(join(plugin, ".mcp.json"), '{"mcpServers":{"linear":{"url":"https://mcp.linear.app/mcp"}}}');
      writeFileSync(join(plugin, ".claude-plugin/plugin.json"), '{"name":"plugin"}');

      const env = { HOME: home, PATH: bin };
      const entry = trackerNamed(trackers(env), "connector-linear");
      const found = [entry?.requirements?.(env), entry?.requirements?.({ ...env, FACTORY_LINEAR_PLUGIN: "/chosen" })];
      expect(found).toStrictEqual([
        { env: { FACTORY_CLAUDE_PROGRAM: claude, FACTORY_LINEAR_PLUGIN: plugin } },
        { env: { FACTORY_CLAUDE_PROGRAM: claude, FACTORY_LINEAR_PLUGIN: "/chosen" } },
      ]);
    });
  });

  it("the connector's name decides which tracker reads a project's tickets", async () => {
    const { list, opened } = trackerList();
    const context = { projectId: projectId("one") };
    const source = await projectSource(
      list,
      { resolveScope: async () => ({ ok: true, value: context }) },
      { FACTORY_INSTANCE_ID: "local" },
    );
    const tickets = [];
    for (connector of ["connector-linear", "connector-second", "connector-other"]) {
      const reply = await (await source(context))?.reader.getIssue({ kind: "identifier", identifier: "1" });
      tickets.push(reply?.ok === false && reply.error.kind === "unavailable" ? reply.error.reason : null);
    }
    const found = { tickets, opened };
    expect(found).toStrictEqual({
      tickets: ["Linear 1 linear:agent:org:address team", "Second 1 linear:agent:org:address team", null],
      opened: ["Linear", "Second"],
    });
  });

  // Why: Acceptance after API startup must serve tickets, with one load shared by concurrent reads.
  it("opens a newly accepted tracker without restarting", async () => {
    const { list } = trackerList();
    const context = { projectId: projectId("one") };
    connector = "connector-own";
    const title = "A ticket from the accepted tracker";
    const own: TrackerEntry = {
      id: connector,
      title: "Own tracker",
      connect: () => () => ({
        async getIssue() {
          return {
            ok: true,
            value: {
              id: "issue",
              identifier: "T-1",
              teamId: "team",
              title,
              description: "",
              state: { id: "todo", teamId: "team", name: "To do", category: "unstarted" },
              labelIds: [],
              archived: false,
              priority: 0,
              createdAtMs: 1,
              updatedAtMs: 1,
              sourceRevision: "one",
              authorship: {
                verdict: "unattributed",
                connectorInstanceId: "linear:agent:org:address",
                sourceObjectId: "issue",
                objectKind: "issue",
                sourceRevision: "one",
              },
              comments: [],
              relations: [],
            },
          };
        },
        health: async () => ({ status: "ok", workspaceId: "test", actorId: "test", actorKind: "service" }),
        listQueue: async () => ({
          ok: true,
          value: { tickets: [], complete: true, backlog: { count: 0, complete: true } },
        }),
      }),
    };
    let accepted = false;
    const reload = mock(async (_env, previous: readonly TrackerEntry[] = []) =>
      accepted ? [...previous, own] : previous,
    );
    const source = await projectSource(
      list,
      { resolveScope: async () => ({ ok: true, value: context }) },
      { FACTORY_INSTANCE_ID: "local", FACTORY_OWN_ROOT: "stand-in" },
      reload,
    );
    const ticket = async () => (await source(context))?.reader.getIssue({ kind: "identifier", identifier: "T-1" });
    expect(await ticket()).toBeUndefined();
    expect(reload).toHaveBeenCalledTimes(1);
    accepted = true;
    for (const result of [...(await Promise.all([ticket(), ticket()])), await ticket()]) {
      expect(result?.ok && result.value.title).toBe(title);
    }
    expect(reload).toHaveBeenCalledTimes(2);
  });

  // Why: the API waits for its database. A check at the start must not end it before that.
  it("a project that can't be read at the start doesn't stop the start, and a missing tracker is named", async () => {
    const { list } = trackerList();
    connector = "connector-other";
    const lines: string[] = [];
    const output = spyOn(process.stderr, "write").mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    try {
      await checkTrackers(
        list,
        {
          async resolveScope(_caller, id) {
            if (id === "down") throw new Error("connection refused");
            return { ok: true, value: { projectId: projectId(id) } };
          },
        },
        { FACTORY_INSTANCE_ID: "local" },
        [projectId("down"), projectId("other")],
      );
    } finally {
      output.mockRestore();
    }
    expect(lines).toStrictEqual([
      "The tracker of down could not be checked at the start.\n",
      "No tickets for other. The factory has no ticket tracker with the name connector-other.\n",
    ]);
  });

  describe("with folder", () => {
    const makeFixture = () => mkdtempSync(join(tmpdir(), "trackers-"));
    let folder: Awaited<ReturnType<typeof makeFixture>>;
    let closeFixture: (() => unknown) | undefined;
    beforeEach(() => {
      folder = makeFixture();
      closeFixture = () => rmSync(folder, { recursive: true });
    });
    afterEach(async () => {
      const close = closeFixture;
      closeFixture = undefined;
      await close?.();
    });

    it("a project file may name each connector of the list, and another name is refused with it", async () => {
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
      const { list, opened } = trackerList();
      const said = [];
      for (const file of files)
        said.push(await projectCommand(["check", file], {}, { trackers: list }).catch(setupMessage));
      expect([...said, opened]).toStrictEqual([
        "The project file is well formed.",
        "The project file is well formed.",
        "The factory has no ticket tracker with the name connector-other.",
        "The factory has no code host with the name connector-other.",
        "The factory has no ticket tracker with the name connector-other.",
        "The factory has no code host with the name connector-other.",
        [],
      ]);
    });
  });

  describe("with data", () => {
    const makeFixture = () => mkdtempSync(join(tmpdir(), "trackers-"));
    let data: Awaited<ReturnType<typeof makeFixture>>;
    let closeFixture: (() => unknown) | undefined;
    beforeEach(() => {
      data = makeFixture();
      closeFixture = () => rmSync(data, { recursive: true });
    });
    afterEach(async () => {
      const close = closeFixture;
      closeFixture = undefined;
      await close?.();
    });

    it("a folder of tickets takes a name of letters and digits, its name as team, and the folder itself", async () => {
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
      const entry = trackerNamed(trackers({ FACTORY_DATA_ROOT: data }), "connector-tickets-folder");
      if (!entry?.advice || !entry.refuseId) expect.unreachable();
      const open = entry.connect();
      const ask = async (name: string, team: string) => {
        const reader = open({ connectorInstanceId: `folder:${name}`, allowedTeamIds: [team] });
        if (!reader) return entry.advice?.();
        const health = await reader.health();
        return health.status === "ok" ? "ok" : entry.advice?.("reason" in health ? health.reason : undefined);
      };
      const ids = [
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
      const names = ids.filter((id) => entry.refuseId?.(id) === undefined);
      const refused = [...new Set(ids.flatMap((id) => entry.refuseId?.(id) ?? []))];
      const checked = [];
      for (const file of files) checked.push(await projectCommand(["check", file], {}).catch(setupMessage));
      const said = [
        await ask("notes", "notes"),
        await ask("notes", "NOTES"),
        await ask("TASK", "TASK"),
        await ask("TASK", "OTHER"),
        await ask("GONE", "GONE"),
      ];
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
  });
});
