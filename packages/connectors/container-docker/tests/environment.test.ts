import { afterEach, beforeEach, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildEnvironment,
  type DockerCommand,
  type EnvironmentBuild,
  findDevcontainer,
} from "@acharapakha/factory-connectors/container-docker";

const base = `sandbox-base@sha256:${"a".repeat(64)}`;
const proxy = "http://token@172.20.0.2:8080";
const network = {
  name: "isolated",
  env: { HTTPS_PROXY: proxy, HTTP_PROXY: proxy, https_proxy: proxy, http_proxy: proxy, NO_PROXY: "localhost" },
};
let input: EnvironmentBuild;
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "environment-"));
  input = { base, network, repository: join(root, "repo"), cache: join(root, "cache"), choice: {} };
  mkdirSync(input.repository);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const file = (path: string, text = "") => writeFileSync(join(input.repository, path), text);

// Why: discovery must never opt a project into running its own build.
it("offers only a devcontainer and keeps the base until selected", async () => {
  file("Dockerfile");
  expect(await findDevcontainer(input.repository)).toBeUndefined();
  file(".devcontainer.json");
  expect(await findDevcontainer(input.repository)).toBe(".devcontainer.json");
  mkdirSync(join(input.repository, ".devcontainer"));
  file(".devcontainer/devcontainer.json");
  expect(await findDevcontainer(input.repository)).toBe(".devcontainer/devcontainer.json");
  expect(await buildEnvironment(input, async () => expect.unreachable())).toEqual({ image: base, notes: [] });
});

const image = `factory-environment@sha256:${"b".repeat(64)}`;
const isolated = {
  Internal: true,
  Containers: { proxy: { IPv4Address: "172.20.0.2/16" } },
  Driver: "bridge",
  Options: {
    "com.docker.network.bridge.gateway_mode_ipv4": "isolated",
  },
  EnableIPv6: false,
  IPAM: { Config: [{}] },
};
function engine() {
  const builds: Parameters<DockerCommand>[] = [];
  const local = new Set<string>();
  const docker: DockerCommand = async (...call) => {
    const [args] = call;
    if (args[0] === "network") return { code: 0, output: JSON.stringify([isolated]) };
    if (args[0] === "build") {
      builds.push(call);
      local.add(image);
    }
    if (args[0] === "image" && args[1] === "inspect") {
      if (args.at(-1) === image && !local.has(image)) return { code: 1, output: "No such image" };
      return { code: 0, output: JSON.stringify([{ Config: {}, RepoDigests: [image] }]) };
    }
    return { code: 0, output: "" };
  };
  return { docker, local, builds };
}

// Why: an export can move or change and Docker can evict an otherwise valid cache entry.
it("reuses a checked digest until inputs change or the image disappears", async () => {
  const { docker, local, builds } = engine();
  input.choice = { dockerfile: "Dockerfile" };
  file("Dockerfile", "FROM debian");
  const build = () => buildEnvironment(input, docker);
  expect(await Promise.all([build(), build()])).toEqual([
    { image, notes: [] },
    { image, notes: [] },
  ]);
  expect(builds.length).toBe(2);
  expect(await build()).toEqual({ image, notes: [] });
  expect(builds.length).toBe(2);
  file("pom.xml", "one");
  await build();
  file("pom.xml", "two");
  await build();
  local.clear();
  await build();
  expect(builds.length).toBe(8);
});

// Why: Docker pulls missing parents outside the isolated build network.
it("pulls public images but requires local registry images to be present", async () => {
  const { docker, local } = engine();
  const pulls: string[] = [];
  const build = (parent: string) =>
    buildEnvironment({ ...input, choice: { image: parent } }, async (...call) => {
      const [args] = call;
      if (args[0] === "pull" && args[1]) {
        pulls.push(args[1]);
        local.add(args[1]);
      }
      if (args[1] === "inspect" && args[2] === parent && !local.has(parent)) return { code: 1, output: "" };
      return docker(...call);
    });
  const allowed = "node:26 org/tool mcr.microsoft.com/devcontainers/java ghcr.io/org/tool reg.example:5000/tool".split(
    " ",
  );
  for (const parent of allowed) expect(await build(parent)).toMatchObject({ image });
  const hosts = "localhost 127.0.0.1:5000 [::1] [2001:db8::1]:443 reg:5000 a.local a.internal a.localhost";
  for (const host of hosts.split(" ")) {
    const parent = `${host}/tool`;
    expect(await build(parent)).toMatchObject({ sentence: expect.stringContaining("yourself") });
    local.add(parent);
    expect(await build(parent)).toMatchObject({ image });
  }
  expect(pulls).toEqual(allowed);
});

// Why: every stage must use only the isolated network and explicit build args.
it("builds a selected JSONC target with no inherited Docker settings and reports skipped hooks", async () => {
  mkdirSync(join(input.repository, ".devcontainer"));
  file(
    ".devcontainer/devcontainer.json",
    `{// build only
 "build":{"dockerfile":"../Dockerfile","context":"..","target":"tools","args":{"MODE":"dev"}},
 "postCreateCommand":"false",}`,
  );
  file("Dockerfile", "FROM debian AS tools");
  input.choice = { devcontainer: ".devcontainer/devcontainer.json", instructions: "RUN echo extra" };
  const { docker, builds } = engine();
  const result = await buildEnvironment(input, docker);
  expect(result).toMatchObject({ image, notes: [expect.stringContaining("postCreateCommand")] });
  expect(builds).toHaveLength(2);
  for (const [args, env] of builds) {
    expect(Object.keys(env).sort()).toEqual(["DOCKER_BUILDKIT", "DOCKER_CONFIG", "DOCKER_HOST", "PATH"]);
    expect(env.DOCKER_BUILDKIT).toBe("0");
    expect(args.slice(args.indexOf("--network"), args.indexOf("--network") + 2)).toEqual(["--network", network.name]);
    for (const [key, value] of Object.entries(network.env)) expect(args).toContain(`${key}=${value}`);
    expect(args.join(" ")).not.toMatch(/--(secret|ssh|mount)/);
  }
  expect(builds[0]?.[0]).toEqual(expect.arrayContaining(["--target", "tools", "MODE=dev"]));
  expect(builds[1]?.[3]).toContain("RUN echo extra");
});

// Why: unsupported settings and paths outside the export must stop before Docker sees a context.
it("refuses ambiguous choices, unsafe inputs and missing isolation", async () => {
  const { docker, builds } = engine();
  const refusal = async (choice: EnvironmentBuild["choice"], reason: string) => {
    expect(await buildEnvironment({ ...input, choice }, docker)).toMatchObject({
      sentence: expect.stringContaining(reason),
    });
  };
  file("Dockerfile", "FROM debian");
  await refusal({ image: "x", dockerfile: "Dockerfile" }, "one");
  writeFileSync(join(root, "file"), "FROM debian");
  symlinkSync(root, join(input.repository, "out"));
  await refusal({ dockerfile: "out/file" }, "inside");
  const unsupported = "features dockerComposeFile runArgs mounts privileged capAdd securityOpt remoteEnv";
  for (const key of unsupported.split(" ")) {
    file("dev.json", JSON.stringify({ image: "x", [key]: true }));
    await refusal({ devcontainer: "dev.json" }, key);
  }
  file("dev.json", '{"build":{"dockerfile":"Dockerfile","context":"out"}}');
  await refusal({ devcontainer: "dev.json" }, "inside");
  await refusal({ instructions: "VOLUME /work" }, "VOLUME");
  await refusal({ instructions: "ADD https://example.org/file /work" }, "ADD");
  await refusal({ instructions: "ARG HTTPS_PROXY" }, "proxy");
  await refusal({ instructions: "COPY --from=example.org/image /file /work" }, "stage");
  input.network = { ...network, env: { ...network.env, HTTPS_PROXY: "http://other:8080" } };
  await refusal({ image: "x" }, "proxy");
  input.network = { ...network, name: "" };
  await refusal({ image: "x" }, "network");
  expect(builds).toHaveLength(0);
});

// Why: keep the failing command's diagnostics useful without returning the whole build or proxy credentials.
it("returns the last twenty lines with corrective advice", async () => {
  const { docker } = engine();
  input.choice = { image: "debian" };
  const lines = Array.from({ length: 25 }, (_, i) => `line ${i}`);
  const fail = (output: string) =>
    buildEnvironment(input, async (...params) => (params[0][0] === "build" ? { code: 1, output } : docker(...params)));
  expect(await fail(`${lines.join("\n")}\n`)).toEqual({
    sentence: expect.stringMatching(/allowedHosts.*https/),
    lines: lines.slice(-20),
  });
  expect(await fail("\u001b[0mfactory-missing-node\n")).toMatchObject({ sentence: expect.stringContaining("node") });
  expect(await fail(proxy)).toMatchObject({ lines: ["[proxy]"] });
  expect(await fail("the --mount option requires BuildKit")).toMatchObject({
    sentence: expect.stringContaining("BuildKit"),
  });
});

// Why: a successful build alone cannot authorize an image for sandbox creation.
it("declines inherited volumes and missing repository digests", async () => {
  const { docker } = engine();
  input.choice = { image: "example" };
  for (const [Config, reason] of [
    [{ Volumes: { "/var": {} } }, "VOLUME"],
    [{}, "containerd"],
  ] as const) {
    const removed: string[] = [];
    const result = await buildEnvironment(input, async (...params) => {
      if (params[0][1] === "rm") removed.push(params[0][2] ?? "");
      return params[0][0] === "image" && params[0][1] === "inspect"
        ? { code: 0, output: JSON.stringify([{ Config }]) }
        : docker(...params);
    });
    expect(result).toMatchObject({ sentence: expect.stringContaining(reason) });
    expect(removed).toHaveLength(2);
  }
});
