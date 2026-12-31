import { expect, it } from "bun:test";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateProjectId } from "@acharapakha/factory-contracts";
import { currentTools, sandboxNetwork } from "../src/bindings/network.ts";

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
it("compares the runner description with the current owner file", async () => {
  const root = await mkdtemp(join(tmpdir(), "project-tools-"));
  const file = join(root, "project.yaml");
  try {
    await writeFile(file, "projectId: docs\nenvironment: { tools: Maven }\n", { mode: 0o600 });
    expect(await currentTools(file, "docs", "Maven")).toBe(true);
    expect(await currentTools(file, "docs", "Rust")).toBe(false);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
