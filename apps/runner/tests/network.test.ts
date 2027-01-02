import { expect, it } from "bun:test";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { ok } from "@acharapakha/factory-contracts/kernel";
import type { SessionHostOptions } from "@acharapakha/factory-features/session/activities/host";
import { sandboxNetwork, savedEnvironment } from "../src/bindings/network.ts";
import { parseHostSettings, parseRunnerConfig } from "../src/bindings/runner.ts";
import { openSessionHost } from "../src/bindings/session.ts";
import { machine } from "./machine.ts";
import { closeMachineFiles } from "./machine-programs.ts";

it("new sandboxes get the latest owner hosts and previous snapshots keep their grants", async () => {
  const root = await mkdtemp(join(tmpdir(), "project-network-"));
  const projectId = "00000000-0000-4000-8000-000000000001";
  if (!validateProjectId(projectId)) expect.unreachable();
  const projectFile = join(root, "docs.yaml");
  const proxy = { projectFile, hosts: [], idFile: "", settingsFile: "" };
  const write = (value: string) =>
    writeFile(projectFile, `projectId: ${projectId}\nallowedHosts: ${value}\n`, { mode: 0o600 });

  try {
    await write("[registry.npmjs.org]");
    const first = await sandboxNetwork(proxy, projectId);
    await write("[packages.example.org]");
    const second = await sandboxNetwork(proxy, projectId);
    await write("[]");
    expect(await sandboxNetwork(proxy, projectId)).toStrictEqual({ hosts: [] });
    expect(first.hosts).toStrictEqual(["registry.npmjs.org"]);
    expect(second.hosts).toStrictEqual(["packages.example.org"]);

    await write("[packages.example.org]\ninternet: open");
    expect((await sandboxNetwork(proxy, projectId)).hosts).toBe("any");
    await write("[packages.example.org]\ninternet: listed");
    expect((await sandboxNetwork(proxy, projectId)).hosts).toStrictEqual(["packages.example.org"]);
    await write("[packages.example.org]\ninternet: all");
    await expect(sandboxNetwork(proxy, projectId)).rejects.toThrow("internet");

    const registry = { url: "https://packages.example.org/npm/", credential: "team-read", privateNetwork: true };
    await write(`[]\nnpmRegistry: ${JSON.stringify(registry)}`);
    expect(await sandboxNetwork(proxy, projectId)).toEqual({ hosts: [], npmRegistry: registry });
    await write(`[]\nnpmRegistry: ${JSON.stringify({ ...registry, credential: "../escaped" })}`);
    await expect(sandboxNetwork(proxy, projectId)).rejects.toThrow("Check npmRegistry in the owner file.");
    await write("[https://packages.example.org]");
    await expect(sandboxNetwork(proxy, projectId)).rejects.toThrow("Check the owner file and its permissions.");
    await write("[packages.example.org]");
    const link = join(root, "link.yaml");
    await symlink(projectFile, link);
    await expect(sandboxNetwork({ ...proxy, projectFile: link }, projectId)).rejects.toThrow("allowedHosts");
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

// Why: a file edit must block the previous setup even before the project restarts.
it("identifies each saved environment and its target independently of file formatting", async () => {
  const root = await mkdtemp(join(tmpdir(), "project-tools-"));
  const file = join(root, "project.yaml");
  try {
    const write = (environment: string) =>
      writeFile(
        file,
        `projectId: docs
configuration:
  configId: config
  repos: [{ repoId: main, codeHostInstanceId: host, externalRepoId: remote, baseRef: trunk }]
  connectors: []
  profileImports: []
environment: ${environment}
`,
        { mode: 0o600 },
      );
    await write("{ tools: Maven, instructions: RUN true }");
    const saved = await savedEnvironment(file, "docs");
    expect(saved).toMatchObject({ environment: { tools: "Maven" }, repository: { repoId: "main", baseRef: "trunk" } });
    await write("{ instructions: RUN true, tools: Maven }");
    expect((await savedEnvironment(file, "docs"))?.revision).toBe(saved?.revision);
    await write("{ tools: Maven, instructions: RUN false }");
    expect((await savedEnvironment(file, "docs"))?.revision).not.toBe(saved?.revision);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

// Why: removing a host or private registry grant from the owner file must take effect on the very next sandbox.
it("revoking an allowed host or npm registry grant in the project file removes it for the next sandbox", async () => {
  try {
    const { env, home } = machine();
    const {
      projectIds: [projectId],
      hostId,
    } = parseRunnerConfig(env);
    if (!projectId) expect.unreachable();
    const projectFile = join(home, "project.yaml");
    const proxyIdFile = join(home, "proxy.cid");
    const proxySettings = join(home, "proxy-settings");
    await writeFile(proxyIdFile, `${"a".repeat(64)}\n`, { mode: 0o600 });
    const registry = { url: "https://packages.example.org/npm/", credential: "team-read", privateNetwork: true };
    await writeFile(
      projectFile,
      `projectId: ${projectId}\nallowedHosts: [registry.npmjs.org, packages.example.org]\nnpmRegistry: ${JSON.stringify(registry)}\n`,
      { mode: 0o600 },
    );
    const settings = parseHostSettings({
      ...env,
      FACTORY_PROJECT_FILE: projectFile,
      FACTORY_ALLOWED_HOSTS: "legacy.example.org",
      FACTORY_PROXY_ID_FILE: proxyIdFile,
      FACTORY_PROXY_SETTINGS: proxySettings,
    });
    let options: SessionHostOptions | undefined;
    await expect(
      openSessionHost(settings, projectId, hostId, () => {}, undefined, undefined, undefined, {
        scanner: async () => ok({ scan: async () => ok([]), extractSecret: async () => ok(undefined) }),
        observer: () => {
          throw new Error("No observer");
        },
        async createHost(given) {
          options = given;
          throw new Error("Host reached");
        },
      }),
    ).rejects.toThrow("Host reached");
    if (!options) expect.unreachable();

    const first = await options.repository("main");
    expect(first.hosts).toStrictEqual(["registry.npmjs.org", "packages.example.org"]);
    expect(first.npmRegistry).toStrictEqual(registry);

    await writeFile(
      projectFile,
      `projectId: ${projectId}\nallowedHosts: [registry.npmjs.org]\nnpmRegistry: ${JSON.stringify(registry)}\n`,
      { mode: 0o600 },
    );
    const afterHostRemoved = await options.repository("main");
    expect(afterHostRemoved.hosts).toStrictEqual(["registry.npmjs.org"]);
    expect(afterHostRemoved.npmRegistry).toStrictEqual(registry);

    await writeFile(projectFile, `projectId: ${projectId}\nallowedHosts: []\n`, { mode: 0o600 });
    const afterGrantRemoved = await options.repository("main");
    expect(afterGrantRemoved.hosts).toStrictEqual([]);
    expect("npmRegistry" in afterGrantRemoved).toBe(false);
  } finally {
    closeMachineFiles();
  }
});
