import { afterEach, beforeEach, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
const parentId = `sha256:${"c".repeat(64)}`;
const absent = { code: 1, output: "[]\nError response from daemon: No such image: missing" };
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
      if (args.at(-1) === image && !local.has(image)) return absent;
      return { code: 0, output: JSON.stringify([{ Id: parentId, Config: {}, RepoDigests: [image] }]) };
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

// Why: a tag can move between requests or between inspection and the build.
it("keys and builds every external stage by its local image ID", async () => {
  const { docker, builds } = engine();
  input.choice = { dockerfile: "Dockerfile" };
  file(
    "Dockerfile",
    "FROM scratch AS empty\nFROM tools:\\\ndev AS tools\nFROM tools\nFROM runtime\nRUN echo tools:dev",
  );
  let tools = `sha256:${"d".repeat(64)}`;
  const build = () =>
    buildEnvironment(input, async (...call) => {
      const [args] = call;
      if (args[1] === "inspect" && args[2] === "tools:dev")
        return { code: 0, output: JSON.stringify([{ Id: tools, Config: {} }]) };
      return docker(...call);
    });
  expect(await build()).toMatchObject({ image });
  tools = `sha256:${"e".repeat(64)}`;
  expect(await build()).toMatchObject({ image });
  expect(builds).toHaveLength(4);
  expect(builds[2]?.[3]).toBe(
    `FROM scratch AS empty\nFROM ${tools} AS tools\nFROM tools\nFROM ${parentId}\nRUN echo tools:dev`,
  );
});

it("resolves stage names case-insensitively in FROM and COPY", async () => {
  const { docker, builds } = engine();
  input.choice = { dockerfile: "Dockerfile" };
  file("Dockerfile", "FROM debian AS Alpine\nFROM aLpInE\nCOPY --from=ALPINE /etc/os-release /release");
  expect(await buildEnvironment(input, docker)).toMatchObject({ image });
  expect(builds[0]?.[3]).toBe(`FROM ${parentId} AS Alpine\nFROM aLpInE\nCOPY --from=ALPINE /etc/os-release /release`);
});

// Why: only a missing image warrants a pull or an expensive rebuild.
it("reports inspection problems without pulling or rebuilding", async () => {
  const { docker, builds } = engine();
  input.choice = { image: "tools:dev" };
  await buildEnvironment(input, docker);
  const pulls: string[] = [];
  for (const name of ["tools:dev", image]) {
    const result = await buildEnvironment(input, async (...call) => {
      const [args] = call;
      if (args[0] === "pull") pulls.push(name);
      if (args[1] === "inspect" && args[2] === name) return { code: 1, output: "daemon busy" };
      return docker(...call);
    });
    expect(result).toMatchObject({ sentence: expect.stringMatching(/inspect/i), lines: ["daemon busy"] });
  }
  const invalid = await buildEnvironment(input, async (...call) =>
    call[0][2] === image ? { code: 0, output: "invalid" } : docker(...call),
  );
  expect(invalid).toMatchObject({ sentence: expect.stringMatching(/inspect/i) });
  expect(pulls).toEqual([]);
  expect(builds).toHaveLength(2);
});

it("checks the network before pulling but skips it on cache hits", async () => {
  const { docker } = engine();
  input.choice = { image: "tools:dev" };
  await buildEnvironment(input, docker);
  input.network = { ...network, env: { ...network.env, HTTPS_PROXY: "bad-url" } };
  const calls: string[] = [];
  const build = (reply?: typeof absent) =>
    buildEnvironment(input, async (...call) => {
      const [args] = call;
      if (args[0] === "network" || args[0] === "pull") calls.push(args[0]);
      if (reply && args[1] === "inspect" && args[2] === "tools:dev") return reply;
      return docker(...call);
    });
  expect(await build()).toMatchObject({ image });
  expect(calls).toEqual([]);
  expect(await build(absent)).toMatchObject({ sentence: expect.stringContaining("proxy") });
  expect(calls).toEqual(["network"]);
  expect(await build({ code: 1, output: "daemon busy bad-url" })).toMatchObject({
    sentence: expect.stringContaining("inspect"),
    lines: ["daemon busy [proxy]"],
  });
});

it("reports the failed parent pull with sanitized diagnostics", async () => {
  const { docker } = engine();
  input.choice = { image: "tools:missing" };
  const result = await buildEnvironment(input, async (...call) => {
    const [args] = call;
    if (args[0] === "pull") return { code: 1, output: `\u001b[0mmanifest unknown ${proxy} token\n` };
    if (args[2] === "tools:missing") return absent;
    return docker(...call);
  });
  expect(result).toMatchObject({
    sentence: expect.stringMatching(/pull.*tools:missing/i),
    lines: ["manifest unknown [proxy] [proxy]"],
  });
});

it("honors cancellation as Docker confirms a cached digest", async () => {
  const { docker } = engine();
  input.choice = { image: "tools:dev" };
  await buildEnvironment(input, docker);
  const cancel = new AbortController();
  const result = await buildEnvironment({ ...input, signal: cancel.signal }, async (...call) => {
    const reply = await docker(...call);
    if (call[0][2] === image) cancel.abort();
    return reply;
  });
  expect(result).toMatchObject({ sentence: expect.stringContaining("cancelled") });
});

// Why: Docker can create a tag before the caller observes cancellation.
for (const stage of [1, 2]) {
  it(`removes all unpublished tags on cancellation after build ${stage}`, async () => {
    const { docker } = engine();
    const cancel = new AbortController();
    const tags: string[] = [];
    const removed: string[] = [];
    input.choice = { image: "tools:dev" };
    const result = await buildEnvironment({ ...input, signal: cancel.signal }, async (...call) => {
      const [args] = call;
      const reply = await docker(...call);
      if (args[0] === "build") {
        tags.push(args[args.indexOf("-t") + 1] ?? "");
        if (tags.length === stage) cancel.abort();
      }
      if (args[1] === "rm") removed.push(args[2] ?? "");
      return reply;
    });
    expect(result).toMatchObject({ sentence: expect.stringContaining("cancelled") });
    expect(removed).toEqual(tags.reverse());
  });
}

it("keeps the original error and names a lock that could not be removed", async () => {
  const { docker } = engine();
  input.choice = { image: "tools:dev" };
  let lock = "";
  const result = await buildEnvironment(input, async (...call) => {
    if (call[0][0] !== "build") return docker(...call);
    lock = readdirSync(input.cache).find((name) => name.endsWith(".lock")) ?? "";
    renameSync(input.cache, join(root, "moved"));
    writeFileSync(input.cache, "");
    return { code: 1, output: "factory-missing-git\n" };
  });
  expect(lock).toEndWith(".lock");
  expect(result).toMatchObject({
    sentence: expect.stringContaining("git"),
    lines: expect.arrayContaining(["factory-missing-git", expect.stringContaining(lock)]),
  });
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
      if (args[1] === "inspect" && args[2] === parent && !local.has(parent)) return absent;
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
  expect(builds[1]?.[3]).toStartWith(`FROM ${parentId} AS factory\n`);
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
    buildEnvironment(input, async (...params) => {
      if (params[0][1] === "rm") return absent;
      return params[0][0] === "build" ? { code: 1, output } : docker(...params);
    });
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
        ? { code: 0, output: JSON.stringify([{ Id: parentId, Config }]) }
        : docker(...params);
    });
    expect(result).toMatchObject({ sentence: expect.stringContaining(reason) });
    expect(removed).toHaveLength(2);
  }
});
