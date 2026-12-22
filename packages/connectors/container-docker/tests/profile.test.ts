import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
import * as docker from "@acharapakha/factory-connectors/container-docker";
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

const profileDir = resolve(import.meta.dirname, "../../../../images/sandbox-base");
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
const labels = {
  "factory.managed": "true",
  "factory.instance": "local",
  "factory.project_id": "project",
  "factory.operation_id": "net",
  "factory.spec_digest": "9".repeat(64),
};
const network = {
  Id: networkId,
  Name: "factory-sandbox-network-2fc42b48e5a6f8d5a659c73521b1f071072bd485",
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
const resourceNetwork = {
  Id: networkId,
  Name: "factory-resource-network-42bb1c5bccd43a81c8d19516449a424c2db5450a",
  Driver: "bridge",
  Labels: { ...labels, "factory.kind": "resource-network" },
};
const rewrite = "/usr/local/bin/sandbox-rewrite";
const entry = "/usr/local/bin/sandbox-entry";
const probe = "e".repeat(64);

function fixture(t: TestContext, policy: ImageClassPolicy = manifest) {
  const dataRoot = realpathSync(mkdtempSync(join(tmpdir(), "docker-")));
  t.after(() => rmSync(dataRoot, { recursive: true, force: true }));
  const project = join(dataRoot, "projects/project");
  const workspace = join(project, "runs/run/workspace");
  const home = join(project, "runs/run/home/task");
  const data = join(project, "resources/db/data");
  for (const dir of [workspace, home, data]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const calls: docker.EngineRequest[] = [];
  const routes: Record<string, unknown> = {
    "/version": { Version: "28.0.0", ApiVersion: "1.48" },
    "/info": { ID: "engine", SecurityOptions: ["name=seccomp"] },
    "/networks/create": { Id: probe },
    "/networks?filters": [],
    "/containers/json?all=true&filters": [],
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
  const options = {
    profileDir,
    dataRoot,
    instanceId: "local",
    imagePolicy: policy,
    socketPath: "/test.sock",
    fs: {
      isSocket: async () => true,
      readdir: async () => ["sandbox-agy.42"],
      readFile: async (path) => (path.endsWith("/name") ? "sandbox-agy\n" : "enforce\n"),
      readAcl: async () => privateAcl,
    },
    transport: async (request) => {
      calls.push(request);
      if (request.path === "/networks/create") {
        assert.ok(isRecord(request.body));
        routes[`/networks/${probe}`] = { ...network, Id: probe, Name: request.body.Name, Labels: request.body.Labels };
      }
      const value = routes[request.path.replace(/(filters)=.+$/, "$1")];
      return {
        statusCode:
          request.method === "DELETE" ? 204 : value === undefined ? 404 : request.method === "POST" ? 201 : 200,
        body: (async function* () {
          yield Buffer.from(JSON.stringify(value ?? null));
        })(),
      };
    },
  } satisfies docker.DockerProfileOptions;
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
      "bash",
      "-c",
      "trap 'exit 0' TERM INT; exec 3<> <(:); : > /tmp/.keeper-ready; while :; do read -r -u 3 _; done",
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
      MemorySwap: 4294967296,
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
  ["runs/run/home/task", "runs/run/home/other"],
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
function stagedSkill(project: string) {
  const root = join(project, "runs/run/skills");
  mkdirSync(join(root, "review/scripts"), { recursive: true, mode: 0o700 });
  writeFileSync(join(root, "review/SKILL.md"), "read this\n", { mode: 0o444 });
  writeFileSync(join(root, "review/scripts/check"), "#!/bin/sh\n", { mode: 0o555 });
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  const listing = `${sha("read this\n")} - SKILL.md\n${sha("#!/bin/sh\n")} x scripts/check\n`;
  return { root, skills: [{ skillId: "review", digest: `sha256:${sha(listing)}` }] };
}
test("a checking run's workspace and the skills are mounted read-only", async (t) => {
  const { project, load, workspace, home } = fixture(t);
  const { root, skills } = stagedSkill(project);
  const body = success(await load().sandbox({ ...sandbox, workspace: "read_only_clone", skills }));
  assert.deepEqual(body.HostConfig.Mounts, [
    { Type: "bind", Source: workspace, Target: "/workspace", ReadOnly: true },
    { Type: "bind", Source: home, Target: "/home/sandbox", ReadOnly: false },
    { Type: "bind", Source: root, Target: "/etc/factory/skills", ReadOnly: true },
  ]);
});

// Why: an agent follows its skills, so one that differs from what was approved must stop the run.
for (const [reason, change] of [
  ["changed", (root: string) => writeFileSync(join(root, "review/SKILL.md"), "read that\n", { mode: 0o444 })],
  ["writable", (root: string) => chmodSync(join(root, "review/SKILL.md"), 0o644)],
  ["linked elsewhere", (root: string) => symlinkSync("/etc/hosts", join(root, "review/hosts"))],
  ["missing", (root: string) => rmSync(join(root, "review"), { recursive: true })],
  ["accompanied by another", (root: string) => mkdirSync(join(root, "extra"))],
] as const) {
  test(`a skill that is ${reason} stops the create before transport`, async (t) => {
    const { project, load, calls } = fixture(t);
    const { root, skills } = stagedSkill(project);
    if (reason === "changed") rmSync(join(root, "review/SKILL.md"));
    change(root);
    assert.equal(failure(await load().sandbox({ ...sandbox, skills })), "policy_violation");
    assert.equal(calls.length, 0);
  });
}

test("a public ancestor exposes private homes even when the leaf is private", async (t) => {
  const { project, load, calls } = fixture(t);
  chmodSync(join(project, "runs/run/home"), 0o755);
  assert.equal(failure(await load().sandbox(sandbox)), "policy_violation");
  assert.equal(calls.length, 0);
});

const privateAcl = [
  "user::rwx",
  "user:10001:rwx",
  "group::---",
  "mask::rwx",
  "other::---",
  "default:user::rwx",
  `default:user:${process.getuid?.()}:rwx`,
  "default:user:10001:rwx",
  "default:group::---",
  "default:mask::rwx",
  "default:other::---",
].join("\n");

for (const [reason, acl] of [
  ["plain group permissions", "user::rwx\ngroup::rwx\nother::---"],
  ["an owning group grant", privateAcl.replace("group::---", "group::r-x")],
  ["a named group", `${privateAcl}\ngroup:42:r-x`],
  ["another user", `${privateAcl}\nuser:12345:rwx`],
  ["an inherited group grant", privateAcl.replace("default:group::---", "default:group::rwx")],
  ["a missing mask", privateAcl.replace("mask::rwx\n", "")],
  ["an unreadable ACL", undefined],
] as const) {
  test(`Linux refuses ${reason} on the assignment home before transport`, async (t) => {
    t.mock.property(process, "platform", "linux");
    const { home, load, options, calls } = fixture(t);
    chmodSync(home, 0o770);
    options.fs.readAcl = async () => {
      if (acl === undefined) throw new Error("unavailable");
      return acl;
    };
    assert.equal(failure(await load().sandbox(sandbox)), "policy_violation");
    assert.equal(calls.length, 0);
  });
}
test("Linux permits the provisioned ACL mask only on workspace and assignment home", async (t) => {
  t.mock.property(process, "platform", "linux");
  const { workspace, home, project, data, routes, load } = fixture(t);
  for (const dir of [home, workspace, data]) chmodSync(dir, 0o770);
  const translator = load();
  success(await translator.sandbox(sandbox));
  chmodSync(join(project, "runs/run/home"), 0o750);
  assert.equal(failure(await translator.sandbox(sandbox)), "policy_violation");
  routes[`/networks/${networkId}`] = resourceNetwork;
  assert.equal(failure(await translator.resource(resource)), "policy_violation");
});

for (const kind of ["sandbox", "resource"] as const) {
  test(`${kind} rechecks mounts after daemon calls`, async (t) => {
    const { project, home, data, options, routes, load } = fixture(t);
    if (kind === "resource") routes[`/networks/${networkId}`] = resourceNetwork;
    const leaf = kind === "resource" ? data : home;
    const transport = options.transport;
    options.transport = async (request) => {
      if (request.method === "DELETE" && request.path === `/networks/${probe}`) {
        rmSync(leaf, { recursive: true });
        symlinkSync(join(project, "runs/run/journal"), leaf);
      }
      return transport(request);
    };
    const translator = load();
    const result = kind === "resource" ? await translator.resource(resource) : await translator.sandbox(sandbox);
    assert.equal(failure(result), "policy_violation");
  });
}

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
const agyImage = `example/agy@sha256:${"f".repeat(64)}`;
const agyManifest: ImageClassPolicy = {
  mode: "manifest",
  approvedDigests: { ...manifest.approvedDigests, "sandbox-agy": [agyImage] },
};
test("manifest agy cannot share a resolved ID with a strict image", async (t) => {
  const { routes, load } = fixture(t, agyManifest);
  routes[`/images/${encodeURIComponent(agyImage)}/json`] = { Id: imageId, RepoDigests: [agyImage] };
  assert.equal(failure(await load().sandbox({ ...agy, image: agyImage })), "policy_violation");
});
test("a missing strict manifest is allowed unless agy itself reports its digest", async (t) => {
  const { routes, load } = fixture(t, agyManifest);
  delete routes[`/images/${encodeURIComponent(image)}/json`];
  const repoDigests = [agyImage];
  routes[`/images/${encodeURIComponent(agyImage)}/json`] = { Id: agyId, RepoDigests: repoDigests };
  const translator = load();
  const spec = { ...agy, image: agyImage };
  assert.equal(success(await translator.sandbox(spec)).Image, agyId);
  repoDigests.push(`mirror/${image}`);
  assert.equal(failure(await translator.sandbox(spec)), "policy_violation");
});
test("a malformed strict image inspection is not a missing manifest", async (t) => {
  const { routes, load } = fixture(t, agyManifest);
  routes[`/images/${encodeURIComponent(agyImage)}/json`] = { Id: agyId, RepoDigests: [agyImage] };
  routes[`/images/${encodeURIComponent(image)}/json`] = {};
  assert.equal(failure(await load().sandbox({ ...agy, image: agyImage })), "io");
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
    const body = success(await load().sandbox({ ...agy, workspace: "none" }));
    assert.equal(body.Image, agyId);
    assert.deepEqual(body.Entrypoint, [entry]);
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
  mkdirSync(join(project, "runs/run/home/task"), { recursive: true, mode: 0o700 });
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
  assert.deepEqual(body.Entrypoint, [rewrite]);
  assert.deepEqual(body.Env, ["CLAUDE_CODE_OAUTH_TOKEN=canary"]);
  assert.ok(!JSON.stringify(body.Labels).includes("canary"));
  assert.deepEqual(body.HostConfig.SecurityOpt, ["no-new-privileges:true", security]);
});
test("Codex uses the rewrite helper only for the keeper and enforces the exec environment", async (t) => {
  const { load, project } = fixture(t, local);
  mkdirSync(join(project, "runs/run/home/task"), { recursive: true, mode: 0o700 });
  const codex = { ...sandbox, profileClass: "sandbox-codex", provider: "codex", image: "codex:local" } as const;
  const translate = load();
  const argv = ["codex", "--version"];
  const persistent = success(await translate.sandbox(codex));
  assert.deepEqual(persistent.Entrypoint, [rewrite]);
  const oneshot = success(await translate.sandbox({ ...codex, oneshotCommand: argv }));
  assert.deepEqual(oneshot.Entrypoint, [entry]);
  assert.deepEqual(oneshot.Cmd, argv);

  const state: Extract<ContainerState, { status: "running" }> = {
    status: "running",
    operationId: "op",
    handle: { id: probe, name: "container", scope, imageId },
    context: {
      kind: "sandbox",
      scope,
      profileClass: codex.profileClass,
      provider: codex.provider,
      authMode: "native_isolated",
      hasOutputScanner: false,
    },
  };
  const body = success(translate.exec(state, { argv }));
  assert.deepEqual(body.Cmd, [entry, ...argv]);
  assert.equal(body.User, "10001:10001");
  assert.equal(body.Privileged, false);
  assert.equal(failure(translate.exec(state, { argv, env: { PATH: "/tmp" } })), "policy_violation");
});
test("resource exec keeps the image user and refuses privilege", (t) => {
  const { load } = fixture(t);
  const state: Extract<ContainerState, { status: "running" }> = {
    status: "running",
    operationId: "setup",
    handle: { id: probe, name: "db", scope: resource.scope, imageId },
    context: { kind: "resource", scope: resource.scope },
  };
  const body = success(load().exec(state, { argv: ["status"] }));
  assert.equal(body.Privileged, false);
  assert.ok(!("User" in body));
  assert.deepEqual(body.Cmd, ["status"]);
});
test("a resource cannot use a sandbox network even in the same project", async (t) => {
  assert.equal(failure(await fixture(t).load().resource(resource)), "policy_violation");
});
test("resources require a healthy daemon with seccomp support", async (t) => {
  const { routes, load } = fixture(t);
  routes[`/networks/${networkId}`] = resourceNetwork;
  routes["/info"] = { ID: "engine", SecurityOptions: [] };
  assert.equal(failure(await load().resource(resource)), "unsupported");
  routes["/version"] = {};
  assert.equal(failure(await load().resource(resource)), "io");
});
test("resources bind only project data and publish only to loopback", async (t) => {
  const { routes, load, data } = fixture(t);
  routes[`/networks/${networkId}`] = resourceNetwork;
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
      SecurityOpt: ["no-new-privileges:true", security],
      PidsLimit: 40,
      Memory: 67108864,
      MemorySwap: 67108864,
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
// Why: the request must be copied before it is checked, or the checked mount is not the one used.
test("a resource mount cannot replace itself while it is being checked", async (t) => {
  const { routes, load } = fixture(t);
  routes[`/networks/${networkId}`] = resourceNetwork;
  const mounts = [{ relativeSubpath: "data", target: "/data", readOnly: true }];
  mounts[0] = new Proxy(
    { relativeSubpath: "data", target: "/data", readOnly: true },
    {
      getOwnPropertyDescriptor(target, key) {
        mounts[0] = { relativeSubpath: "../db/data", target: "/other", readOnly: false };
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    },
  );
  assert.equal(failure(await load().resource({ ...resource, mounts })), "invalid_spec");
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
