import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import * as projects from "@acharapakha/factory-features/projects/api";
import { acceptOwn, addOwn, findOwnConnector, type listOwn } from "@acharapakha/factory-platform/own";
import * as db from "@acharapakha/factory-platform-db";
import * as provision from "@acharapakha/factory-platform-db/provision";
import {
  chooseCodeHost,
  codeHosts,
  loadCodeHosts,
  pullRequestUrl,
  repositoryName,
} from "../src/bindings/code-hosts.ts";
import { calls, quiet, second } from "./fixtures/code-hosts.ts";

const example = () =>
  readFileSync(new URL("../../../deploy/local/project.example.yaml", import.meta.url), "utf8")
    .replace("<uuid>", crypto.randomUUID())
    .replace("<organization ID>:<organization name>", "0b1c:example")
    .replace("<owner>:<repository>", "octo:widget")
    .replaceAll(/<account[^>]*>/g, "octo")
    .replaceAll(/<[^>]+>/g, "value");

describe("code hosts", () => {
  it("each entry in the list gives its repository name, its pull request link or nothing, and a sentence for an unknown name", () => {
    const found = (() => {
      type Config = Parameters<typeof projects.claimsOf>[0]["configuration"];
      const hosts = [...codeHosts, second, quiet];
      const githubRepo: Config["repos"][number] = {
        repoId: "main",
        baseRef: "main",
        codeHostInstanceId: "github:gh:github.com:octo",
        externalRepoId: "Example:Shop",
      };
      const secondRepo: Config["repos"][number] = {
        repoId: "main",
        baseRef: "main",
        codeHostInstanceId: "second:octo",
        externalRepoId: "Example:Shop",
      };
      type Binding = Config["connectors"][number];
      type Repo = Parameters<typeof chooseCodeHost>[1];
      const bind = (connector: string, connectorInstanceId: string): Binding => ({
        port: "code-host",
        connector,
        connectorInstanceId,
        slot: "main",
        requiredCapabilities: [],
        enrollmentGeneration: 1,
        configDigest: `sha256:${"0".repeat(64)}`,
      });
      const chosen = (connectors: Binding[], repository: Repo) => {
        try {
          return chooseCodeHost({ connectors }, repository, hosts).repositoryName;
        } catch (error) {
          if (!(error instanceof Error)) throw error;
          return error.message;
        }
      };
      const repo = { owner: "example", name: "shop" };
      const claimed = (connectors: Binding[], repos: Config["repos"]) =>
        projects.claimsOf(
          { configuration: { configId: "config", connectors, repos, profileImports: [] }, allowedTeamIds: [] },
          (configuration, entry) => repositoryName(configuration, entry, hosts),
        ).repositories;
      const shown = (value: unknown) => (value === undefined ? "nothing" : value);
      return {
        choices: [
          chosen([bind("connector-github", githubRepo.codeHostInstanceId)], githubRepo),
          chosen(
            [
              bind("connector-github", githubRepo.codeHostInstanceId),
              bind("connector-second", secondRepo.codeHostInstanceId),
            ],
            secondRepo,
          ),
          chosen(
            [
              bind("connector-github", githubRepo.codeHostInstanceId),
              bind("connector-other", secondRepo.codeHostInstanceId),
            ],
            secondRepo,
          ),
          chosen([bind("connector-github", githubRepo.codeHostInstanceId)], { ...githubRepo, externalRepoId: "shop" }),
          chosen([bind("connector-second", secondRepo.codeHostInstanceId)], { ...secondRepo, externalRepoId: "shop" }),
          chosen([bind("connector-github", "another")], secondRepo),
        ],
        claims: [
          claimed([bind("connector-github", githubRepo.codeHostInstanceId)], [githubRepo]),
          claimed(
            [
              bind("connector-github", githubRepo.codeHostInstanceId),
              bind("connector-second", secondRepo.codeHostInstanceId),
            ],
            [secondRepo],
          ),
          shown(claimed([bind("connector-other", secondRepo.codeHostInstanceId)], [secondRepo])),
        ],
        links: [
          pullRequestUrl("github:gh:github.com:octo", repo, 7, hosts),
          pullRequestUrl("second:octo", repo, 7, hosts),
          shown(pullRequestUrl("quiet:octo", repo, 7, hosts)),
        ],
      };
    })();
    expect(found).toStrictEqual({
      choices: [
        "github.com/example/shop",
        "second.example/example/shop",
        "The factory has no code host with the name connector-other.",
        "A repository needs codeHostInstanceId github:gh:<hostname>:<account> and externalRepoId <owner>:<name>.",
        "The connector connector-second can't read the repository's IDs.",
        "The project's configuration has no code host for its repository.",
      ],
      claims: [["github.com/example/shop"], ["second.example/example/shop"], "nothing"],
      links: ["https://github.com/example/shop/pull/7", "https://second.example/example/shop/pulls/7", "nothing"],
    });
  });

  describe("with root", () => {
    const makeFixture = () => realpathSync(mkdtempSync(join(tmpdir(), "code-hosts-")));
    let root: Awaited<ReturnType<typeof makeFixture>>;
    let closeFixture: (() => unknown) | undefined;
    beforeEach(() => {
      root = makeFixture();
      closeFixture = () => rmSync(root, { recursive: true });
    });
    afterEach(async () => {
      const close = closeFixture;
      closeFixture = undefined;
      await close?.();
    });

    it("setup picks the code host whose connectorInstanceId matches the repository, for the copy and the branch rules", async () => {
      mkdirSync(join(root, "postgres"), { mode: 0o700 });
      for (const role of ["factory_app", "factory_migrator"])
        writeFileSync(join(root, "postgres", role), "synthetic-password", { mode: 0o600 });
      const unusedGitHub = `    - port: code-host
      connector: connector-github
      slot: first
      requiredCapabilities: []
      connectorInstanceId: github:gh:github.com:unused
      enrollmentGeneration: 1
      configDigest: sha256:${"0".repeat(64)}
`;
      const secondText = example()
        .replace("  connectors:\n", `  connectors:\n${unusedGitHub}`)
        .replace("connector: connector-github\n      slot: main", "connector: connector-second\n      slot: main")
        .replaceAll("github:gh:github.com:octo", "second:octo");
      const secondFile = join(root, "second.yaml");
      const unknownFile = join(root, "unknown.yaml");
      writeFileSync(secondFile, secondText);
      writeFileSync(unknownFile, secondText.replace("connector-second", "connector-other"));

      const closed = { close: async () => {} };
      const setUpProject: typeof projects.setUpProject = async (input, host) => {
        for (const repo of input.project.configuration.repos)
          await host.copyRepository(input.project.projectId, repo, false);
        return undefined;
      };
      mock.module("@acharapakha/factory-features/projects/api", () => ({ ...projects, setUpProject }));
      mock.module("@acharapakha/factory-platform-db", () => ({
        ...db,
        readiness: () => ({ ...closed, selfCheck: async () => true }),
      }));
      mock.module("@acharapakha/factory-platform-db/provision", () => ({
        ...provision,
        openDirectory: () => closed,
        openSetupRepositories: () => closed,
      }));
      const { projectCommand, setupMessage } = await import("../src/bindings/projects.ts");
      const token = (await deviceLogins(root, fileSecretStore).create("laptop"))();
      const env = {
        FACTORY_LOGIN_ROOT: root,
        FACTORY_TOKEN: token,
        FACTORY_SECRETS_ROOT: root,
        FACTORY_DATA_ROOT: root,
        FACTORY_ACCOUNT_FILE: `${root}/missing`,
        FACTORY_SANDBOX_IMAGE: `example/sandbox@sha256:${"b".repeat(64)}`,
        FACTORY_CLAUDE_PROGRAM: `${root}/missing`,
        FACTORY_MODELS: JSON.stringify({
          main: { provider: "claude", model: "claude-test", effort: "high", modelClass: "coding" },
        }),
        FACTORY_HOST_ID: "mac",
        FACTORY_INSTANCE_ID: "local",
        FACTORY_WORKFLOW_BUILD: "build-1",
        PGHOST: "127.0.0.1",
        PGDATABASE: "factory",
      };
      const hosts = [...codeHosts, second];
      const checked = [
        await projectCommand(["check", secondFile], {}, { codeHosts: hosts }),
        await projectCommand(["check", secondFile]).catch(setupMessage),
        await projectCommand(["check", unknownFile], {}, { codeHosts: hosts }).catch(setupMessage),
      ];
      const active = await projectCommand(["setup", secondFile], env, {
        codeHosts: hosts,
        namespace: async () => {},
        skills: async () => [],
      });
      const found = { checked, merged: active.split("\n")[1], calls };
      expect(found).toStrictEqual({
        checked: [
          "The project file is well formed.",
          "The factory has no code host with the name connector-second.",
          "The factory has no code host with the name connector-other.",
        ],
        merged:
          "The factory merges a change itself, directly into the target branch, once it is approved, by you or by " +
          "whoever this project lets approve for you, and its checks have passed.",
        calls: [
          ["copy", "octo", "octo/widget", "main", true],
          ["dispose", "octo"],
          ["rule", "octo", "octo/widget", "main"],
          ["dispose", "octo"],
        ],
      });
    });

    it("setup and check load the guide's accepted code host with its own login and refuse unaccepted or changed ones", async () => {
      const ownRoot = join(root, "own");
      const ownSecrets = join(root, "own-secrets");
      mkdirSync(ownSecrets, { mode: 0o700 });
      mkdirSync(join(root, "postgres"), { mode: 0o700 });
      for (const role of ["factory_app", "factory_migrator"])
        writeFileSync(join(root, "postgres", role), "synthetic-password", { mode: 0o600 });

      let head = "";
      let staged = "";
      let committed = "";
      let commits = 0;
      const git: NonNullable<Parameters<typeof listOwn>[1]> = async (dir, args) => {
        const [command] = args;
        const files = readdirSync(dir, { recursive: true, withFileTypes: true })
          .filter((file) => file.isFile() && !file.parentPath.startsWith(join(dir, ".git")))
          .map((file) => join(file.parentPath, file.name).slice(dir.length + 1));
        if (command === "init") writeFileSync(join(dir, ".git/HEAD"), "ref: refs/heads/main");
        else if (command === "add")
          staged = JSON.stringify(files.map((file) => [file, readFileSync(join(dir, file), "utf8")]));
        else if (command === "ls-files") {
          const stdout = files.map((file) => `${args.includes("--stage") ? "100644 " : ""}${file}\0`).join("");
          return { code: 0, stdout, bytes: Buffer.from(stdout) };
        } else if (command === "rev-parse") return { code: head ? 0 : 1, stdout: head, bytes: Buffer.from(head) };
        else if (command === "diff") return { code: staged === committed ? 0 : 1, stdout: "", bytes: Buffer.alloc(0) };
        else if (command === "commit") {
          head = (++commits).toString(16).padStart(40, "0");
          committed = staged;
        } else if (command === "log") {
          const stdout = `${head}\0${"1767323045"}\0Install guide code host\n`;
          return { code: 0, stdout, bytes: Buffer.from(stdout) };
        }
        return { code: 0, stdout: "", bytes: Buffer.alloc(0) };
      };

      const name = "connector-code-host";
      const guide = new URL("../../../packages/ports/guide/code-host/", import.meta.url);
      await addOwn(
        ownRoot,
        {
          kind: "connector",
          name,
          why: "Install guide code host",
          files: ["connector.yaml", "index.ts", "conformance.ts"].map((path) => {
            const source = readFileSync(new URL(path, guide), "utf8");
            return {
              path,
              bytes:
                path === "connector.yaml"
                  ? `id: ${name}\nkind: code-host\n`
                  : source.replace('id: "code-host"', `id: "${name}"`),
            };
          }),
        },
        git,
      );

      const file = join(root, "own-host.yaml");
      writeFileSync(
        file,
        example()
          .replace("connector: connector-github", `connector: ${name}`)
          .replaceAll("github:gh:github.com:octo", "example:host")
          .replace("octo:widget", "example:project"),
      );

      const closed = { close: async () => {} };
      mock.module("@acharapakha/factory-features/projects/api", () => ({
        ...projects,
        setUpProject: async (
          input: Parameters<typeof projects.setUpProject>[0],
          host: Parameters<typeof projects.setUpProject>[1],
        ) => {
          for (const repo of input.project.configuration.repos)
            await host.copyRepository(input.project.projectId, repo, false);
          return undefined;
        },
      }));
      mock.module("@acharapakha/factory-platform-db", () => ({
        ...db,
        readiness: () => ({ ...closed, selfCheck: async () => true }),
      }));
      mock.module("@acharapakha/factory-platform-db/provision", () => ({
        ...provision,
        openDirectory: () => closed,
        openSetupRepositories: () => closed,
      }));
      const { projectCommand, setupMessage } = await import("../src/bindings/projects.ts");
      const token = (await deviceLogins(root, fileSecretStore).create("laptop"))();
      const env = {
        FACTORY_LOGIN_ROOT: root,
        FACTORY_TOKEN: token,
        FACTORY_SECRETS_ROOT: root,
        FACTORY_OWN_ROOT: ownRoot,
        FACTORY_OWN_SECRETS_ROOT: ownSecrets,
        FACTORY_DATA_ROOT: root,
        FACTORY_ACCOUNT_FILE: `${root}/missing`,
        FACTORY_SANDBOX_IMAGE: `example/sandbox@sha256:${"b".repeat(64)}`,
        FACTORY_CLAUDE_PROGRAM: `${root}/missing`,
        FACTORY_MODELS: JSON.stringify({
          main: { provider: "claude", model: "claude-test", effort: "high", modelClass: "coding" },
        }),
        FACTORY_HOST_ID: "mac",
        FACTORY_INSTANCE_ID: "local",
        FACTORY_WORKFLOW_BUILD: "build-1",
        PGHOST: "127.0.0.1",
        PGDATABASE: "factory",
      };

      const waiting = `Own connector ${name} is waiting for acceptance until you run factory.ts own accept ${name}.`;
      expect(await projectCommand(["check", file], env).catch(setupMessage)).toBe(waiting);

      const found = await findOwnConnector(ownRoot, name, undefined, git);
      if (!found) expect.unreachable();
      expect(await acceptOwn(ownRoot, name, found.digest, "connector", git)).toBe(true);
      expect(await projectCommand(["check", file], env)).toBe("The project file is well formed.");

      // Without the stored login, mirrorRepository refuses with auth_failed.
      await expect(
        projectCommand(["setup", file], env, { namespace: async () => {}, skills: async () => [] }),
      ).rejects.toThrow("auth_failed");

      const store = fileSecretStore({ root: ownSecrets });
      expect((await store.put("connector-other/token", "wrong-connector-login")).ok).toBe(true);
      await expect(
        projectCommand(["setup", file], env, { namespace: async () => {}, skills: async () => [] }),
      ).rejects.toThrow("auth_failed");

      expect((await store.put(`${name}/token`, "own-host-login")).ok).toBe(true);
      const active = await projectCommand(["setup", file], env, {
        namespace: async () => {},
        skills: async () => [],
      });
      expect(active.split("\n")[1]).toBe(
        "This code host doesn't report branch merge rules. Check the rules of the target branch there.",
      );
      const loaded = await loadCodeHosts(env);
      expect(pullRequestUrl("example:host", { owner: "example", name: "project" }, 1, loaded)).toBeUndefined();

      // Any edit after acceptance requires a new yes.
      appendFileSync(join(ownRoot, "connectors", name, "index.ts"), "// edited\n");
      expect(await projectCommand(["check", file], env).catch(setupMessage)).toBe(waiting);
    });
  });
});
