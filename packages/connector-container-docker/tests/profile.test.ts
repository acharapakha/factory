import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type TestContext, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import * as docker from "@acharapakha/factory-connector-container-docker";
import type {
  ContainerRuntimeResult,
  ContainerState,
  ImageClassPolicy,
  ResourceContainerSpec,
  SandboxCreateSpec,
} from "@acharapakha/factory-ports/container-runtime";

function success<T>(result: ContainerRuntimeResult<T>) {
  if (!result.ok) assert.fail(result.error.kind);
  return result.value;
}
function failure(result: ContainerRuntimeResult<unknown>) {
  if (result.ok) assert.fail("expected failure");
  return result.error.kind;
}

const profileDir = resolve(import.meta.dirname, "../../../images/sandbox-base");
const networkId = "a".repeat(64);
const imageId = `sha256:${"b".repeat(64)}`;
const image = `example/base@sha256:${"c".repeat(64)}`;
const agyId = `sha256:${"d".repeat(64)}`;
const manifest: ImageClassPolicy = {
  mode: "manifest",
  approvedDigests: {
    "sandbox-base": [image],
    "sandbox-claude": [],
    "sandbox-agy": [],
    "sandbox-codex": [],
  },
};
const local: Extract<ImageClassPolicy, { mode: "local_dev" }> = {
  mode: "local_dev",
  localTrustedImages: {
    "sandbox-base": { tag: "base:local" },
    "sandbox-claude": { tag: "claude:local" },
    "sandbox-codex": { tag: "codex:local" },
    "sandbox-agy": { tag: "agy:local" },
  },
};
const scope = { kind: "sandbox", projectId: "project", runId: "run", assignmentId: "task" } as const;
const sandbox: SandboxCreateSpec = {
  scope,
  operationId: "op",
  profileClass: "sandbox-base",
  provider: "agy",
  authMode: "native_isolated",
  image,
  networkId,
  workspace: "isolated_clone",
  env: { FACTORY_GATEWAY_URL: "http://gateway" },
};
const agy: SandboxCreateSpec = { ...sandbox, profileClass: "sandbox-agy", image: "agy:local" };
const labels = { "factory.managed": "true", "factory.instance": "local", "factory.project_id": "project" };
const network = {
  Id: networkId,
  Driver: "bridge",
  Internal: true,
  Options: {
    "com.docker.network.bridge.gateway_mode_ipv4": "isolated",
    "com.docker.network.bridge.gateway_mode_ipv6": "isolated",
  },
  IPAM: { Config: [{}] },
  Labels: { ...labels, "factory.kind": "sandbox-network", "factory.run_id": "run" },
};
const resource: ResourceContainerSpec = {
  scope: { kind: "resource", projectId: "project", resourceId: "db" },
  operationId: "setup",
  image: "db:local",
  networkId,
  limits: { pids: 40, cpus: 0.25, memoryBytes: 67108864, shmBytes: 8388608 },
  mounts: [{ relativeSubpath: "data", target: "/data", readOnly: true }],
  loopbackPorts: [{ containerPort: 1234, hostPort: 2345 }],
  command: ["serve"],
  env: { DB: "test" },
};
const entry = "/usr/local/bin/sandbox-entry";
const probe = "e".repeat(64);

function fixture(t: TestContext, policy: ImageClassPolicy = manifest) {
  const dataRoot = realpathSync(mkdtempSync(join(tmpdir(), "docker-")));
  t.after(() => rmSync(dataRoot, { recursive: true, force: true }));
  const project = join(dataRoot, "projects/project");
  const workspace = join(project, "runs/run/workspace");
  const home = join(project, "harness-home/agy/task");
  const data = join(project, "resources/db/data");
  for (const dir of [workspace, home, data]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const calls: docker.EngineRequest[] = [];
  const routes: Record<string, unknown> = {
    "/version": { Version: "28.0.0", ApiVersion: "1.48" },
    "/info": { ID: "engine", SecurityOptions: ["name=seccomp"] },
    "/networks/create": { Id: probe },
    [`/networks/${probe}`]: network,
    [`/networks/${networkId}`]: network,
    [`/images/${encodeURIComponent(image)}/json`]: {
      Id: imageId,
      RepoDigests: [image],
      Config: { Labels: { class: "sandbox-agy" } },
    },
    ...Object.fromEntries(
      Object.values(local.localTrustedImages).map(({ tag }) => [
        `/images/${encodeURIComponent(tag)}/json`,
        { Id: tag === "agy:local" ? agyId : imageId },
      ]),
    ),
  };
  const options: docker.DockerProfileOptions = {
    profileDir,
    dataRoot,
    instanceId: "local",
    imagePolicy: policy,
    socketPath: "/test.sock",
    fs: {
      isSocket: async () => true,
      readdir: async () => ["sandbox-agy.42"],
      readFile: async (path) => (path.endsWith("/name") ? "sandbox-agy\n" : "enforce\n"),
    },
    transport: async (request) => {
      calls.push(request);
      const value = routes[request.path];
      return {
        statusCode:
          request.method === "DELETE" ? 204 : value === undefined ? 404 : request.method === "POST" ? 201 : 200,
        body: (async function* () {
          yield Buffer.from(JSON.stringify(value ?? null));
        })(),
      };
    },
  };
  return { options, calls, routes, home, workspace, data, project, load: () => success(docker.dockerProfile(options)) };
}

function readFixture(path: string): Record<string, unknown> {
  const data: unknown = JSON.parse(readFileSync(path, "utf8"));
  assert.ok(isRecord(data));
  return data;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const basePolicy = readFixture(join(profileDir, "seccomp.json"));
const security = `seccomp=${JSON.stringify(basePolicy)}`;
test("strict payload pins every field, ignores image labels and keeps the environment explicit", async (t) => {
  const { load, workspace, home, calls } = fixture(t);
  const body = success(await load().sandbox({ ...sandbox, limits: { cpus: 0.5 } }));
  assert.match(body.Labels["factory.spec_digest"], /^[a-f0-9]{64}$/);
  assert.match(body.Labels["factory.created_at_ms"], /^\d+$/);
  assert.deepEqual(body, {
    Image: imageId,
    Hostname: "sandbox",
    User: "10001:10001",
    Entrypoint: [entry],
    Cmd: [
      "node",
      "-e",
      "process.on('SIGTERM',()=>process.exit(0));process.on('SIGINT',()=>process.exit(0));require('fs').writeFileSync('/tmp/.keeper-ready','');setInterval(()=>{},2147483647);",
    ],
    Env: ["FACTORY_GATEWAY_URL=http://gateway"],
    Labels: {
      ...labels,
      "factory.kind": "sandbox",
      "factory.run_id": "run",
      "factory.assignment_id": "task",
      "factory.operation_id": "op",
      "factory.profile_class": "sandbox-base",
      "factory.spec_digest": body.Labels["factory.spec_digest"],
      "factory.created_at_ms": body.Labels["factory.created_at_ms"],
    },
    NetworkingConfig: { EndpointsConfig: { [networkId]: {} } },
    HostConfig: {
      NetworkMode: networkId,
      ReadonlyRootfs: true,
      Privileged: false,
      CapDrop: ["ALL"],
      CapAdd: [],
      Tmpfs: { "/tmp": "rw,nosuid,nodev,size=1g" },
      SecurityOpt: ["no-new-privileges:true", security],
      MaskedPaths: [
        "/proc/acpi",
        "/proc/asound",
        "/proc/interrupts",
        "/proc/kcore",
        "/proc/keys",
        "/proc/latency_stats",
        "/proc/sched_debug",
        "/proc/scsi",
        "/proc/timer_list",
        "/proc/timer_stats",
        "/sys/devices/virtual/powercap",
        "/sys/firmware",
      ],
      ReadonlyPaths: ["/proc/bus", "/proc/fs", "/proc/irq", "/proc/sys", "/proc/sysrq-trigger"],
      LogConfig: { Type: "none" },
      PidsLimit: 1024,
      Memory: 4294967296,
      NanoCpus: 500000000,
      ShmSize: 67108864,
      Mounts: [
        { Type: "bind", Source: workspace, Target: "/workspace", ReadOnly: false },
        { Type: "bind", Source: home, Target: "/home/sandbox", ReadOnly: false },
      ],
    },
  });
  assert.equal(calls.filter((c) => c.path.startsWith("/images/")).length, 1);
});

for (const [file, change] of [
  ["profile.json", { extra: true }],
  ["profile.json", { user: "0" }],
  ["profile.json", { noNewPrivileges: undefined }],
  ["profile.json", { exceptions: { "sandbox-agy": [] } }],
  ["profile.schema.json", { additionalProperties: true }],
  ["seccomp.json", {}],
  ["seccomp.json", { defaultAction: "SCMP_ACT_ALLOW" }],
  ["seccomp.json", { syscalls: [{ action: "unknown", names: ["clone"] }] }],
  ["seccomp.json", { syscalls: [{ action: "SCMP_ACT_ALLOW", names: ["unshare"] }] }],
] as const) {
  test(`${file} refuses ${Object.keys(change)[0] ?? "empty policy"} drift ${JSON.stringify(change)}`, (t) => {
    const { options, calls } = fixture(t);
    const dir = options.dataRoot;
    for (const name of ["profile.json", "profile.schema.json", "seccomp.json"])
      copyFileSync(join(profileDir, name), join(dir, name));
    const path = join(dir, file);
    writeFileSync(path, JSON.stringify(Object.keys(change).length ? { ...readFixture(path), ...change } : {}));
    assert.equal(failure(docker.dockerProfile({ ...options, profileDir: dir })), "invalid_spec");
    assert.equal(calls.length, 0);
  });
}

for (const [reason, change] of [
  ["foreign digest", { image: `other/${image}` }],
  ["extra capabilities", { CapAdd: ["ALL"] }],
  ["unmounted CA", { env: { SSL_CERT_FILE: "/tmp/file" } }],
  ["unscanned token", { authMode: "token_in_sandbox_exception" }],
  ["wrong provider token", { env: { CLAUDE_CODE_OAUTH_TOKEN: "canary" } }],
  ["higher limits", { limits: { memoryBytes: 4294967297 } }],
  ["zero rounded CPU quota", { limits: { cpus: 1e-12 } }],
  ["host namespace", { networkId: "host" }],
  ["sibling assignment", { scope: { ...scope, assignmentId: "../other" } }],
  ["journal override", { mounts: [{ source: "journal" }] }],
] as const) {
  test(`${reason} fails before transport`, async (t) => {
    const { load, calls } = fixture(t);
    const input = { ...sandbox };
    Object.assign(input, change);
    const result = await load().sandbox(input);
    assert.equal(result.ok, false);
    assert.equal(calls.length, 0);
  });
}

for (const [path, target] of [
  ["runs/run/workspace", "runs/run/journal"],
  ["runs/run", "runs/other"],
  ["harness-home/agy/task", "harness-home/agy/other"],
  ["resources/db/data", "resources/other/data"],
] as const) {
  test(`a symlink cannot redirect a mount to ${target}`, async (t) => {
    const { project, load, calls } = fixture(t);
    mkdirSync(join(project, target), { recursive: true, mode: 0o700 });
    rmSync(join(project, path), { recursive: true });
    symlinkSync(join(project, target), join(project, path));
    const translate = load();
    assert.equal(
      failure(await (path.startsWith("resources") ? translate.resource(resource) : translate.sandbox(sandbox))),
      "policy_violation",
    );
    assert.equal(calls.length, 0);
  });
}
test("a public ancestor exposes private homes even when the leaf is private", async (t) => {
  const { project, load, calls } = fixture(t);
  chmodSync(join(project, "harness-home"), 0o755);
  assert.equal(failure(await load().sandbox(sandbox)), "policy_violation");
  assert.equal(calls.length, 0);
});

for (const [reason, patch] of [
  ["a foreign run", { Labels: { ...network.Labels, "factory.run_id": "other" } }],
  ["another instance", { Labels: { ...network.Labels, "factory.instance": "other" } }],
  ["a different network ID", { Id: probe }],
  ["an effective gateway", { IPAM: { Config: [{ Gateway: "<nil>" }] } }],
  ["an external network", { Internal: false }],
] as const) {
  test(`${reason} cannot supply sandbox networking`, async (t) => {
    const { routes, load, calls } = fixture(t);
    routes[`/networks/${networkId}`] = { ...network, ...patch };
    assert.equal((await load().sandbox(sandbox)).ok, false);
    assert.ok(calls.some((c) => c.path === `/networks/${networkId}`));
    assert.ok(calls.every((c) => !c.path.startsWith("/containers/create")));
  });
}

test("the daemon must confirm the approved digest", async (t) => {
  const { routes, load } = fixture(t);
  routes[`/images/${encodeURIComponent(image)}/json`] = { Id: imageId, RepoDigests: [] };
  assert.equal(failure(await load().sandbox(sandbox)), "image_digest_mismatch");
});
test("local tags cannot move past an expected immutable ID", async (t) => {
  const { load } = fixture(t, {
    mode: "local_dev",
    localTrustedImages: { ...local.localTrustedImages, "sandbox-agy": { tag: "agy:local", expectedImageId: imageId } },
  });
  assert.equal(failure(await load().sandbox(agy)), "image_digest_mismatch");
});
test("an agy tag resolving to a strict class never grants exceptions", async (t) => {
  const { routes, load } = fixture(t, local);
  routes["/images/codex%3Alocal/json"] = { Id: agyId };
  assert.equal(failure(await load().sandbox(agy)), "policy_violation");
});
test("AppArmor in complain mode cannot authorize the agy profile", async (t) => {
  const { routes, options, calls } = fixture(t, local);
  routes["/info"] = { ID: "engine", SecurityOptions: ["name=seccomp", "name=apparmor"] };
  const translate = success(
    docker.dockerProfile({
      ...options,
      fs: { isSocket: async () => true, readdir: async () => ["agy.1"], readFile: async () => "complain" },
    }),
  );
  assert.equal(failure(await translate.sandbox(agy)), "apparmor_profile_missing");
  assert.ok(calls.every((c) => !c.path.startsWith("/containers/create")));
});
for (const armor of [true, false]) {
  test(`verified agy narrows clone and only unmasks proc, AppArmor ${armor ? "enabled" : "absent"}`, async (t) => {
    const { routes, load, home } = fixture(t, local);
    if (armor) routes["/info"] = { ID: "engine", SecurityOptions: ["name=seccomp", "name=apparmor"] };
    const body = success(await load().sandbox({ ...agy, workspace: "none", oneshotCommand: ["true"] }));
    assert.equal(body.Image, agyId);
    assert.deepEqual(body.Cmd, ["true"]);
    const host = body.HostConfig;
    assert.deepEqual(host.Mounts, [{ Type: "bind", Source: home, Target: "/home/sandbox", ReadOnly: false }]);
    assert.deepEqual(host.MaskedPaths, ["/sys/devices/virtual/powercap", "/sys/firmware"]);
    assert.deepEqual(host.ReadonlyPaths, []);
    const effective = host.SecurityOpt[1];
    assert.ok(effective);
    assert.match(effective, /^seccomp=/);
    const expected = structuredClone(basePolicy);
    assert.ok(Array.isArray(expected.syscalls));
    const rules: unknown[] = expected.syscalls;
    const clone = rules.find(
      (rule) =>
        isRecord(rule) &&
        Array.isArray(rule.names) &&
        rule.names[0] === "clone" &&
        isDeepStrictEqual(rule.args, [{ index: 0, value: 2114060288, op: "SCMP_CMP_MASKED_EQ" }]),
    );
    assert.ok(isRecord(clone));
    clone.args = [{ index: 0, value: 2122448896, op: "SCMP_CMP_MASKED_EQ" }];
    const { exceptions } = readFixture(join(profileDir, "profile.json"));
    assert.ok(isRecord(exceptions) && Array.isArray(exceptions["sandbox-agy"]));
    for (const rule of exceptions["sandbox-agy"])
      if (isRecord(rule) && isRecord(rule.seccompAllow)) rules.push({ ...rule.seccompAllow, action: "SCMP_ACT_ALLOW" });
    assert.deepEqual(JSON.parse(effective.slice(8)), expected);
    assert.deepEqual(host.SecurityOpt.slice(2), armor ? ["apparmor=sandbox-agy"] : []);
  });
}
test("a class-specific token needs scanning and never enters ownership labels", async (t) => {
  const { load, project } = fixture(t, local);
  mkdirSync(join(project, "harness-home/claude/task"), { recursive: true, mode: 0o700 });
  const body = success(
    await load().sandbox({
      ...sandbox,
      provider: "claude",
      profileClass: "sandbox-claude",
      image: "claude:local",
      authMode: "token_in_sandbox_exception",
      outputScanner: { overlapBytes: 32, scan: () => ({ kind: "clean" }) },
      env: { CLAUDE_CODE_OAUTH_TOKEN: "canary" },
    }),
  );
  assert.deepEqual(body.Env, ["CLAUDE_CODE_OAUTH_TOKEN=canary"]);
  assert.ok(!JSON.stringify(body.Labels).includes("canary"));
  assert.deepEqual(body.HostConfig.SecurityOpt, ["no-new-privileges:true", security]);
});
test("every sandbox exec restores templates and enforces the same environment policy", (t) => {
  const { load } = fixture(t);
  const state: Extract<ContainerState, { status: "running" }> = {
    status: "running",
    operationId: "op",
    handle: { id: probe, name: "container", scope, imageId },
    context: {
      kind: "sandbox",
      scope,
      profileClass: "sandbox-base",
      provider: "agy",
      authMode: "native_isolated",
      hasOutputScanner: false,
    },
  };
  const translate = load();
  const argv = ["node", "--version"];
  assert.deepEqual(success(translate.exec(state, { argv })).Cmd, [entry, ...argv]);
  assert.equal(failure(translate.exec(state, { argv, env: { PATH: "/tmp" } })), "policy_violation");
});
test("a resource cannot use a sandbox network even in the same project", async (t) => {
  assert.equal(failure(await fixture(t).load().resource(resource)), "policy_violation");
});
test("resources bind only project data and publish only to loopback", async (t) => {
  const { routes, load, data } = fixture(t);
  routes[`/networks/${networkId}`] = {
    Id: networkId,
    Driver: "bridge",
    Labels: { ...labels, "factory.kind": "resource-network" },
  };
  const body = success(await load().resource(resource));
  assert.deepEqual(body, {
    Image: "db:local",
    Cmd: ["serve"],
    Env: ["DB=test"],
    ExposedPorts: { "1234/tcp": {} },
    NetworkingConfig: { EndpointsConfig: { [networkId]: {} } },
    Labels: {
      ...labels,
      "factory.kind": "resource",
      "factory.resource_id": "db",
      "factory.operation_id": "setup",
      "factory.spec_digest": body.Labels["factory.spec_digest"],
      "factory.created_at_ms": body.Labels["factory.created_at_ms"],
    },
    HostConfig: {
      NetworkMode: networkId,
      Privileged: false,
      CapDrop: ["ALL"],
      CapAdd: [],
      SecurityOpt: ["no-new-privileges:true"],
      PidsLimit: 40,
      Memory: 67108864,
      NanoCpus: 250000000,
      ShmSize: 8388608,
      Mounts: [{ Type: "bind", Source: data, Target: "/data", ReadOnly: true }],
      PortBindings: { "1234/tcp": [{ HostIp: "127.0.0.1", HostPort: "2345" }] },
    },
  });
});

test("an explicit undefined limit cannot erase a mandatory ceiling", async (t) => {
  const { load, calls } = fixture(t);
  const input = { ...sandbox };
  Object.assign(input, { limits: { memoryBytes: undefined } });
  assert.equal(failure(await load().sandbox(input)), "invalid_spec");
  assert.equal(calls.length, 0);
});
test("a proxy cannot replace a validated environment during translation", async (t) => {
  const { load, calls } = fixture(t);
  const input = new Proxy(sandbox, {
    get(target, key, receiver) {
      return key === "env" ? { PATH: "/tmp" } : Reflect.get(target, key, receiver);
    },
  });
  assert.equal(failure(await load().sandbox(input)), "invalid_spec");
  assert.equal(calls.length, 0);
});
test("uncloneable nested inputs return a typed error before transport", async (t) => {
  const { load, calls } = fixture(t);
  assert.equal(failure(await load().resource({ ...resource, limits: new Proxy(resource.limits, {}) })), "invalid_spec");
  assert.equal(calls.length, 0);
});

test("unknown fields in unselected class entries cannot weaken local trust", (t) => {
  const { options } = fixture(t, local);
  const policy = structuredClone(local);
  Object.assign(policy.localTrustedImages["sandbox-codex"], { expectedId: imageId });
  assert.equal(failure(docker.dockerProfile({ ...options, imagePolicy: policy })), "invalid_spec");
});

test("scanner inspection cannot change the approved environment", async (t) => {
  const { load, calls } = fixture(t);
  const env = { ...sandbox.env };
  const outputScanner = new Proxy(
    { overlapBytes: 32, scan: () => ({ kind: "clean" as const }) },
    {
      get(target, key, receiver) {
        env.PATH = "/tmp";
        return Reflect.get(target, key, receiver);
      },
    },
  );
  assert.equal(failure(await load().sandbox({ ...sandbox, env, outputScanner })), "invalid_spec");
  assert.equal(calls.length, 0);
});

test("inspecting a scanner cannot switch the image after approval", async (t) => {
  class Scanner {
    overlapBytes = 32;
    get scan() {
      input.image = "other:local";
      return () => ({ kind: "clean" as const });
    }
  }
  const input = { ...agy, outputScanner: new Scanner() };
  const { load: localProfile, routes } = fixture(t, local);
  routes["/images/other%3Alocal/json"] = { Id: `sha256:${probe}` };
  assert.equal(success(await localProfile().sandbox(input)).Image, agyId);
});
