import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { acceptOwn, addOwn, findOwnConnector } from "@acharapakha/factory-platform/own";
import { type Answer, standInFor } from "@acharapakha/factory-testkit-processes";
import { serve } from "../src/bindings/serve.ts";
import { main } from "../src/bindings/start.ts";
import { loadTrackers, trackerNamed } from "../src/bindings/trackers.ts";

type Tree = Map<string, Buffer>;
type Commit = { id: string; message: string; tree: Tree; changed: string[] };
const repositories = new Map<string, { index: Tree; history: Commit[] }>();

function diskTree(root: string): Tree {
  const files: Tree = new Map();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const file = join(entry.parentPath, entry.name);
    const path = relative(root, file);
    if (entry.isFile() && !path.startsWith(".git/")) files.set(path, readFileSync(file));
  }
  return files;
}

standInFor({
  git({ args, input }): Answer {
    const offset = args.indexOf("-C");
    const root = args[offset + 1];
    const command = args[offset + 2];
    if (offset < 0 || !root) throw new Error("Missing Git repository");
    if (command === "init") {
      writeFileSync(join(root, ".git", "HEAD"), "ref: refs/heads/main\n");
      repositories.set(root, { index: new Map(), history: [] });
      return {};
    }
    const repo = repositories.get(root);
    if (!repo) throw new Error("Git repository was not initialized");
    const head = repo.history.at(-1);
    const separator = args.indexOf("--");
    const paths = separator < 0 ? [] : args.slice(separator + 1);
    const selected = (file: string) =>
      !paths.length || paths.some((path) => file === path || file.startsWith(`${path}/`));
    const differs = (file: string) => {
      const current = repo.index.get(file);
      const previous = head?.tree.get(file);
      return current && previous ? !current.equals(previous) : current !== previous;
    };
    const changed = () => [...new Set([...repo.index.keys(), ...(head?.tree.keys() ?? [])])].filter(differs);
    switch (command) {
      case "add":
        for (const file of repo.index.keys()) if (selected(file)) repo.index.delete(file);
        for (const [file, bytes] of diskTree(root)) if (selected(file)) repo.index.set(file, bytes);
        return {};
      case "ls-files": {
        const files = args.includes("--others")
          ? new Set([...repo.index.keys(), ...diskTree(root).keys()])
          : repo.index.keys();
        const stage = args.includes("--stage");
        return {
          stdout: [...files]
            .filter(selected)
            .sort()
            .map((file) => (stage ? `100644 ${"0".repeat(40)} 0\t${file}\0` : `${file}\0`))
            .join(""),
        };
      }
      case "rev-parse":
        return head ? { stdout: `${head.id}\n` } : { status: 1 };
      case "diff":
        return { status: changed().some(selected) ? 1 : 0 };
      case "commit": {
        const files = changed().filter(selected);
        if (!files.length) return { status: 1 };
        const tree = new Map(head?.tree);
        for (const file of files) {
          const value = repo.index.get(file);
          if (value) tree.set(file, value);
          else tree.delete(file);
        }
        const id = (repo.history.length + 1).toString(16).padStart(40, "0");
        repo.history.push({ id, message: input.trim(), tree, changed: files });
        return {};
      }
      case "log": {
        const commit = repo.history.findLast((entry) => entry.changed.some(selected));
        return commit ? { stdout: `${commit.id}\0${"1767323045"}\0${commit.message}\n` } : {};
      }
      default:
        throw new Error(`Unexpected Git command: ${args.join(" ")}`);
    }
  },
});

async function install(root: string, name: string, code: string, accepted = true) {
  await addOwn(root, {
    kind: "connector",
    name,
    why: "Install tracker",
    files: [
      { path: "connector.yaml", bytes: "kind: work-source\n" },
      { path: "index.ts", bytes: code },
    ],
  });
  if (accepted) {
    const found = await findOwnConnector(root, name);
    if (!found) expect.unreachable();
    if (!(await acceptOwn(root, name, found.digest))) expect.unreachable();
  }
}

const connector = (id: string) => `
export const connector = {
  id: "${id}",
  title: "Test tracker",
  open({ connectorInstanceId, allowedTeamIds, secret }) {
    return {
      async getIssue({ identifier }) {
        const name = identifier === "A-1" ? "token" : identifier;
        const authorized = await secret(name) === "fixture-login";
        return { ok: true, value: { identifier, teamId: allowedTeamIds[0], title: authorized ? connectorInstanceId : "Denied" } };
      },
    };
  },
};
`;

describe("own tracker", () => {
  describe("with home", () => {
    const makeFixture = () => realpathSync(mkdtempSync(join(tmpdir(), "api-own-tracker-")));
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

    it("the API loads accepted trackers in order and uses the same list for checking a project", async () => {
      const root = join(home, "own");
      const marker = join(home, "unexpected-import");
      const touched = `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "loaded");`;
      await install(root, "connector-a-broken", 'throw new Error("private diagnostic");');
      await install(root, "connector-jira", connector("connector-jira"));
      await install(root, "connector-linear", touched + connector("connector-linear"));
      await install(root, "connector-mismatch", connector("another-id"));
      await install(root, "connector-waiting", touched + connector("connector-waiting"), false);

      await install(root, "connector-oversized", touched + connector("connector-oversized"));
      writeFileSync(join(root, "connectors/connector-oversized/extra"), Buffer.alloc(1024 * 1024));
      mkdirSync(join(root, "skills", "notes"), { recursive: true });
      symlinkSync(marker, join(root, "skills", "notes", "link"));

      const env = { FACTORY_OWN_ROOT: root, FACTORY_OWN_SECRETS_ROOT: join(home, "secrets/own") };
      const waiting =
        "Own connector connector-waiting is waiting for acceptance until you run factory.ts own accept connector-waiting.";
      const start = async (root: string) => {
        const lines: string[] = [];
        const server = {
          address: () => ({ address: "127.0.0.1", family: "IPv4", port: 8080 }),
          close: (done: () => void) => done(),
          closeIdleConnections() {},
          closeAllConnections() {},
        };
        let stop: (() => void) | undefined;
        await serve(
          { ...env, FACTORY_OWN_ROOT: root, FACTORY_API_PORT: "0" },
          { listen: async () => server },
          {
            out() {},
            err: (line) => {
              lines.push(line);
            },
            onSignal: (_signal, handler) => {
              stop = handler;
            },
          },
        );
        if (!stop) expect.unreachable("The API did not register a shutdown handler");
        stop();
        return lines.join("");
      };
      const stderr = await start(root);
      if (!stderr.includes(waiting)) expect.unreachable();
      for (const name of ["connector-a-broken", "connector-mismatch", "connector-linear"])
        expect(stderr.split("\n").filter((line) => line.includes(name)).length, stderr).toBe(1);
      expect(stderr).toMatch(/^Own connector connector-oversized could not be loaded\.$/m);
      expect(stderr).not.toMatch(/private diagnostic/);
      expect(() => readFileSync(marker)).toThrow(expect.objectContaining({ code: "ENOENT" }));

      const text = readFileSync(new URL("../../../deploy/local/project.example.yaml", import.meta.url), "utf8")
        .replace("<uuid>", crypto.randomUUID())
        .replaceAll(/<[^>]+>/g, "value");
      const file = join(home, "project.yaml");
      const check = async (name: string) => {
        writeFileSync(file, text.replace("connector-linear", name));
        let stdout = "";
        let stderr = "";
        const status = await main(["project", "check", file], env, {
          out: (line) => {
            stdout += line;
          },
          err: (line) => {
            stderr += line;
          },
          onSignal() {},
        });
        return { status, stdout, stderr };
      };
      for (const name of ["connector-jira", "connector-linear"]) {
        const { status, stdout, stderr } = await check(name);
        expect(status, stderr).toBe(0);
        expect(stdout.trim()).toBe("The project file is well formed.");
      }
      for (const [name, message] of [
        ["connector-oversized", "Own connector connector-oversized could not be loaded."],
        ["connector-waiting", waiting],
      ] as const) {
        const { status, stderr } = await check(name);
        expect(status).toBe(1);
        expect(stderr.trim()).toBe(message);
      }

      expect(await start(file)).toMatch(/^The own connectors folder could not be read\.$/m);
    });
  });

  describe("with home", () => {
    const makeFixture = () => realpathSync(mkdtempSync(join(tmpdir(), "api-own-login-")));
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

    it("an own tracker reads only its own login, including one stored after startup", async () => {
      const root = join(home, "own");
      await install(root, "connector-jira", connector("connector-jira"));
      const secrets = join(home, "own-logins");
      const entries = await loadTrackers({ FACTORY_OWN_ROOT: root, FACTORY_OWN_SECRETS_ROOT: secrets });
      expect(entries.map(({ id }) => id)).toEqual(["connector-linear", "connector-tickets-folder", "connector-jira"]);
      const reader = trackerNamed(entries, "connector-jira")?.connect()({
        connectorInstanceId: "jira:example",
        allowedTeamIds: ["team-a"],
      });
      if (!reader) expect.unreachable();
      const ticket = (identifier: string) => reader.getIssue({ kind: "identifier", identifier });
      await expect(ticket("A-1")).rejects.toThrow(/factory\.ts own secret connector-jira token/);

      mkdirSync(secrets, { mode: 0o700 });
      const store = fileSecretStore({ root: secrets });
      expect((await store.put("connector-other/token", "other-login")).ok).toBe(true);
      await expect(ticket("../connector-other/token")).rejects.toThrow(/invalid secret name/i);
      await expect(ticket("connector-other/token")).rejects.toThrow(/invalid secret name/i);
      await expect(ticket("A-1")).rejects.toThrow(/factory\.ts own secret connector-jira token/);

      expect((await store.put("connector-jira/token", "fixture-login")).ok).toBe(true);
      expect<unknown>(await ticket("A-1")).toEqual({
        ok: true,
        value: { identifier: "A-1", teamId: "team-a", title: "jira:example" },
      });
    });
  });
});
