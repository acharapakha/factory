import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TestContext, test } from "node:test";
import { PROGRAM_LIMIT_MS } from "./fixtures/programs.ts";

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

const example = () =>
  readFileSync(new URL("../../../deploy/local/project.example.yaml", import.meta.url), "utf8")
    .replace("<uuid>", crypto.randomUUID())
    .replace("<organization ID>:<organization name>", "0b1c:example")
    .replace("<owner>:<repository>", "octo:widget")
    .replaceAll(/<account[^>]*>/g, "octo")
    .replaceAll(/<[^>]+>/g, "value");

const secondEntry = `
  const calls = [];
  const second = {
    id: "connector-second",
    place({ codeHostInstanceId, externalRepoId }) {
      const [, account] = /^second:([^:]+)$/.exec(codeHostInstanceId) ?? [];
      const [, owner, name] = /^([^:]+):([^:]+)$/.exec(externalRepoId) ?? [];
      return account && owner && name ? { account, repo: { owner, name } } : undefined;
    },
    repositoryName: ({ repo }) => ("second.example/" + repo.owner + "/" + repo.name).toLowerCase(),
    pullRequestUrl: (connectorInstanceId, { owner, name }, n) =>
      connectorInstanceId.startsWith("second:") ? "https://second.example/" + owner + "/" + name + "/pulls/" + n : undefined,
    open: ({ account, repo }) => ({
      async mirrorRepository({ branch, path }) {
        calls.push(["copy", account, repo.owner + "/" + repo.name, branch, path.endsWith("/main")]);
        return { ok: true, value: { revision: "a".repeat(40) } };
      },
      async mergeRule(target, branch) {
        calls.push(["rule", account, target.owner + "/" + target.name, branch]);
        return {
          ok: true,
          value: {
            requiresChecks: true,
            requiresUpToDate: true,
            requiresMergeQueue: false,
            requiredApprovals: 0,
            requiresCodeOwnerReview: false,
            requiresConversationResolution: false,
          },
        };
      },
      async dispose() {
        calls.push(["dispose", account]);
      },
    }),
  };
  const quiet = {
    ...second,
    id: "connector-quiet",
    pullRequestUrl: () => undefined,
  };
`;

test("each entry in the list gives its repository name, its pull request link or nothing, and a sentence for an unknown name", () => {
  const found = answers(`
    import { claimsOf } from "@acharapakha/factory-features/projects/api";
    import { chooseCodeHost, codeHosts, pullRequestUrl, repositoryName } from "./src/bindings/code-hosts.ts";
    ${secondEntry}
    const hosts = [...codeHosts, second, quiet];
    const githubRepo = { codeHostInstanceId: "github:gh:github.com:octo", externalRepoId: "Example:Shop" };
    const secondRepo = { codeHostInstanceId: "second:octo", externalRepoId: "Example:Shop" };
    const bind = (connector, connectorInstanceId) => ({ port: "code-host", connector, connectorInstanceId });
    const chosen = (connectors, repository) => {
      try {
        return chooseCodeHost({ connectors }, repository, hosts).repositoryName;
      } catch (error) {
        return error.message;
      }
    };
    const repo = { owner: "example", name: "shop" };
    const claimed = (connectors, repos) =>
      claimsOf(
        { configuration: { connectors, repos }, allowedTeamIds: [] },
        (configuration, entry) => repositoryName(configuration, entry, hosts),
      ).repositories;
    const shown = (value) => (value === undefined ? "nothing" : value);
    console.log(JSON.stringify({
      choices: [
        chosen([bind("connector-github", githubRepo.codeHostInstanceId)], githubRepo),
        chosen([bind("connector-github", githubRepo.codeHostInstanceId), bind("connector-second", secondRepo.codeHostInstanceId)], secondRepo),
        chosen([bind("connector-github", githubRepo.codeHostInstanceId), bind("connector-other", secondRepo.codeHostInstanceId)], secondRepo),
        chosen([bind("connector-github", githubRepo.codeHostInstanceId)], { ...githubRepo, externalRepoId: "shop" }),
        chosen([bind("connector-second", secondRepo.codeHostInstanceId)], { ...secondRepo, externalRepoId: "shop" }),
        chosen([bind("connector-github", "another")], secondRepo),
      ],
      claims: [
        claimed([bind("connector-github", githubRepo.codeHostInstanceId)], [githubRepo]),
        claimed([bind("connector-github", githubRepo.codeHostInstanceId), bind("connector-second", secondRepo.codeHostInstanceId)], [secondRepo]),
        shown(claimed([bind("connector-other", secondRepo.codeHostInstanceId)], [secondRepo])),
      ],
      links: [
        pullRequestUrl("github:gh:github.com:octo", repo, 7, hosts),
        pullRequestUrl("second:octo", repo, 7, hosts),
        shown(pullRequestUrl("quiet:octo", repo, 7, hosts)),
      ],
    }));
  `);
  assert.deepEqual(found, {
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

test("setup picks the code host whose connectorInstanceId matches the repository, for the copy and the branch rules", (t: TestContext) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "code-hosts-")));
  t.after(() => rmSync(root, { recursive: true }));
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

  const found = answers(
    `
    import { mock } from "node:test";
    import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
    import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
    import * as projects from "@acharapakha/factory-features/projects/api";
    import * as db from "@acharapakha/factory-platform-db";
    import * as provision from "@acharapakha/factory-platform-db/provision";
    ${secondEntry}
    const closed = { close: async () => {} };
    mock.module("@acharapakha/factory-features/projects/api", {
      exports: {
        ...projects,
        async setUpProject(input, host) {
          for (const repo of input.project.configuration.repos)
            await host.copyRepository(input.project.projectId, repo, false);
        },
      },
    });
    mock.module("@acharapakha/factory-platform-db", {
      exports: { ...db, readiness: () => ({ ...closed, selfCheck: async () => true }) },
    });
    mock.module("@acharapakha/factory-platform-db/provision", {
      exports: { ...provision, openDirectory: () => closed, openSetupRepositories: () => closed },
    });
    const { codeHosts } = await import("./src/bindings/code-hosts.ts");
    const { projectCommand, setupMessage } = await import("./src/bindings/projects.ts");
    const [root, secondFile, unknownFile] = process.argv.slice(1);
    const token = (await deviceLogins(root, fileSecretStore).create("laptop"))();
    const env = {
      FACTORY_LOGIN_ROOT: root,
      FACTORY_TOKEN: token,
      FACTORY_SECRETS_ROOT: root,
      FACTORY_DATA_ROOT: root,
      FACTORY_ACCOUNT_FILE: root + "/missing",
      FACTORY_SANDBOX_IMAGE: "example/sandbox@sha256:" + "b".repeat(64),
      FACTORY_CLAUDE_PROGRAM: root + "/missing",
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
    console.log(JSON.stringify({ checked, merged: active.split("\\n")[1], calls }));
  `,
    root,
    secondFile,
    unknownFile,
  );
  assert.deepEqual(found, {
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
