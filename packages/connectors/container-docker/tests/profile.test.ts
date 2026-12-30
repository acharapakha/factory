import { afterEach, beforeEach, describe, expect, it } from "bun:test";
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
import * as docker from "@acharapakha/factory-connectors/container-docker";
import type {
  ContainerRuntimeResult,
  ContainerState,
  ImageClassPolicy,
  ResourceContainerSpec,
  SandboxCreateSpec,
} from "@acharapakha/factory-ports/container-runtime";

function success<T>(result: ContainerRuntimeResult<T>) {
  if (!result.ok) expect.unreachable(result.error.kind);
  return result.value;
}
function failure(result: ContainerRuntimeResult<unknown>) {
  if (result.ok) expect.unreachable("expected failure");
  return result.error.kind;
}

const profileDir = resolve(import.meta.dirname, "../../../../images/sandbox-base");
const networkId = "a".repeat(64);
const imageId = `sha256:${"b".repeat(64)}`;
const image = `example/base@sha256:${"c".repeat(64)}`;
const manifest: ImageClassPolicy = {
  mode: "manifest",
  approvedDigests: {
    "sandbox-base": [image],
  },
};
const local: Extract<ImageClassPolicy, { mode: "local_dev" }> = {
  mode: "local_dev",
  localTrustedImages: {
    "sandbox-base": { tag: "base:local" },
  },
};
const scope = { kind: "sandbox", projectId: "project", runId: "run", assignmentId: "task" } as const;
const sandbox: SandboxCreateSpec = {
  scope,
  operationId: "op",
  profileClass: "sandbox-base",
  provider: "agy",
  image,
  networkId,
  workspace: "isolated_clone",
  env: { FACTORY_GATEWAY_URL: "http://gateway" },
};
const localSandbox: SandboxCreateSpec = { ...sandbox, image: "base:local" };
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
const entry = "/usr/local/bin/sandbox-entry";
const probe = "e".repeat(64);

function fixture(dataRoot: string) {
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
      Config: { Labels: { class: "other" } },
    },
    "/images/base%3Alocal/json": { Id: imageId },
  };
  const options = {
    profileDir,
    dataRoot,
    instanceId: "local",
    imagePolicy: manifest as ImageClassPolicy,
    socketPath: "/test.sock",
    fs: {
      isSocket: async () => true,
      readAcl: async () => privateAcl,
    },
    transport: async (request) => {
      calls.push(request);
      if (request.path === "/networks/create") {
        if (!isRecord(request.body)) expect.unreachable();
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
  if (!isRecord(data)) expect.unreachable();
  return data;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const basePolicy = readFixture(join(profileDir, "seccomp.json"));
const security = `seccomp=${JSON.stringify(basePolicy)}`;

function stagedSkill(project: string) {
  const root = join(project, "runs/run/skills");
  mkdirSync(join(root, "review/scripts"), { recursive: true, mode: 0o700 });
  writeFileSync(join(root, "review/SKILL.md"), "read this\n", { mode: 0o444 });
  writeFileSync(join(root, "review/scripts/check"), "#!/bin/sh\n", { mode: 0o555 });
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  const listing = `${sha("read this\n")} - SKILL.md\n${sha("#!/bin/sh\n")} x scripts/check\n`;
  return { root, skills: [{ skillId: "review", digest: `sha256:${sha(listing)}` }] };
}

const privateAcl = [
  "user::rwx",
  "user:10001:rwx",
  "group::---",
  "mask::rwx",
  "other::---",
  "default:user::rwx",
  // When the runner is uid 10001, both grants are the same ACL entry.
  ...new Set([`default:user:${process.getuid?.()}:rwx`, "default:user:10001:rwx"]),
  "default:group::---",
  "default:mask::rwx",
  "default:other::---",
].join("\n");

describe("profile", () => {
  let root: string;
  let platform: NodeJS.Platform;
  let profile: ReturnType<typeof fixture>;
  beforeEach(() => {
    platform = process.platform;
    root = mkdtempSync(join(tmpdir(), "docker-"));
    profile = fixture(realpathSync(root));
  });
  afterEach(() => {
    try {
      rmSync(root, { recursive: true, force: true });
    } finally {
      if (process.platform !== platform) Object.assign(process, { platform });
    }
  });

  it("strict payload pins every field, ignores image labels and keeps the environment explicit", async () => {
    const { load, workspace, home, calls } = profile;
    const bypass = "localhost,127.0.0.1,::1,[::1]";
    const body = success(
      await load().sandbox({
        ...sandbox,
        limits: { cpus: 0.5 },
        env: { ...sandbox.env, NO_PROXY: bypass, no_proxy: bypass },
      }),
    );
    expect(body.Labels["factory.spec_digest"]).toMatch(/^[a-f0-9]{64}$/);
    expect(body.Labels["factory.created_at_ms"]).toMatch(/^\d+$/);
    expect<unknown>(body).toStrictEqual({
      Image: imageId,
      Hostname: "sandbox",
      User: "10001:10001",
      Entrypoint: [entry],
      Cmd: [
        "bash",
        "-c",
        "trap 'exit 0' TERM INT; exec 3<> <(:); : > /tmp/.keeper-ready; while :; do read -r -u 3 _; done",
      ],
      Env: ["FACTORY_GATEWAY_URL=http://gateway", `NO_PROXY=${bypass}`, `no_proxy=${bypass}`],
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
    if (calls.filter((c) => c.path.startsWith("/images/")).length !== 1) expect.unreachable();
  });

  for (const [file, change] of [
    ["profile.json", { extra: true }],
    ["profile.json", { user: "0" }],
    ["profile.json", { noNewPrivileges: undefined }],
    ["profile.json", { exceptions: {} }],
    ["profile.json", { nativeLoginTargets: { "sandbox-base": { file: ".codex/auth.json" } } }],
    ["profile.json", { mounts: [{ source: "/login", target: "/home/sandbox", readOnly: true }] }],
    ["profile.schema.json", { additionalProperties: true }],
    ["seccomp.json", {}],
    ["seccomp.json", { defaultAction: "SCMP_ACT_ALLOW" }],
    ["seccomp.json", { syscalls: [{ action: "unknown", names: ["clone"] }] }],
    ["seccomp.json", { syscalls: [{ action: "SCMP_ACT_ALLOW", names: ["unshare"] }] }],
  ] as const) {
    it(`${file} refuses ${Object.keys(change)[0] ?? "empty policy"} drift ${JSON.stringify(change)}`, () => {
      const { options, calls } = profile;
      const dir = options.dataRoot;
      for (const name of ["profile.json", "profile.schema.json", "seccomp.json"])
        copyFileSync(join(profileDir, name), join(dir, name));
      const path = join(dir, file);
      writeFileSync(path, JSON.stringify(Object.keys(change).length ? { ...readFixture(path), ...change } : {}));
      expect(failure(docker.dockerProfile({ ...options, profileDir: dir }))).toBe("invalid_spec");
      if (calls.length !== 0) expect.unreachable();
    });
  }

  for (const [reason, change] of [
    ["foreign digest", { image: `other/${image}` }],
    ["extra capabilities", { CapAdd: ["ALL"] }],
    ["unmounted CA", { env: { SSL_CERT_FILE: "/tmp/file" } }],
    ["a mode of authentication", { authMode: "native_isolated" }],
    ["a provider's login", { env: { CLAUDE_CODE_OAUTH_TOKEN: "canary" } }],
    ["a provider's image", { profileClass: "sandbox-claude" }],
    ["higher limits", { limits: { memoryBytes: 4294967297 } }],
    ["zero rounded CPU quota", { limits: { cpus: 1e-12 } }],
    ["host namespace", { networkId: "host" }],
    ["sibling assignment", { scope: { ...scope, assignmentId: "../other" } }],
    ["journal override", { mounts: [{ source: "journal" }] }],
  ] as const) {
    it(`${reason} fails before transport`, async () => {
      const { load, calls } = profile;
      const input = { ...sandbox };
      Object.assign(input, change);
      const result = await load().sandbox(input);
      if (result.ok !== false) expect.unreachable();
      if (calls.length !== 0) expect.unreachable();
    });
  }

  for (const [path, target] of [
    ["runs/run/workspace", "runs/run/journal"],
    ["runs/run", "runs/other"],
    ["runs/run/home/task", "runs/run/home/other"],
    ["resources/db/data", "resources/other/data"],
  ] as const) {
    it(`a symlink cannot redirect a mount to ${target}`, async () => {
      const { project, load, calls } = profile;
      mkdirSync(join(project, target), { recursive: true, mode: 0o700 });
      rmSync(join(project, path), { recursive: true });
      symlinkSync(join(project, target), join(project, path));
      const translate = load();
      expect(
        failure(await (path.startsWith("resources") ? translate.resource(resource) : translate.sandbox(sandbox))),
      ).toBe("policy_violation");
      if (calls.length !== 0) expect.unreachable();
    });
  }

  it("a checking run's workspace and the skills are mounted read-only", async () => {
    const { project, load, workspace, home } = profile;
    const { root, skills } = stagedSkill(project);
    const body = success(await load().sandbox({ ...sandbox, workspace: "read_only_clone", skills }));
    expect(body.HostConfig.Mounts).toStrictEqual([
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
    it(`a skill that is ${reason} stops the create before transport`, async () => {
      const { project, load, calls } = profile;
      const { root, skills } = stagedSkill(project);
      if (reason === "changed") rmSync(join(root, "review/SKILL.md"));
      change(root);
      expect(failure(await load().sandbox({ ...sandbox, skills }))).toBe("policy_violation");
      if (calls.length !== 0) expect.unreachable();
    });
  }

  it("a public ancestor exposes private homes even when the leaf is private", async () => {
    const { project, load, calls } = profile;
    chmodSync(join(project, "runs/run/home"), 0o755);
    expect(failure(await load().sandbox(sandbox))).toBe("policy_violation");
    if (calls.length !== 0) expect.unreachable();
  });

  describe("Linux ACL validation", () => {
    beforeEach(() => {
      Object.assign(process, { platform: "linux" });
    });

    for (const [reason, acl] of [
      ["plain group permissions", "user::rwx\ngroup::rwx\nother::---"],
      ["an owning group grant", privateAcl.replace("group::---", "group::r-x")],
      ["a named group", `${privateAcl}\ngroup:42:r-x`],
      ["another user", `${privateAcl}\nuser:12345:rwx`],
      ["an inherited group grant", privateAcl.replace("default:group::---", "default:group::rwx")],
      ["a missing mask", privateAcl.replace("mask::rwx\n", "")],
      ["an unreadable ACL", undefined],
    ] as const) {
      it(`Linux refuses ${reason} on the assignment home before transport`, async () => {
        const { home, load, options, calls } = profile;
        chmodSync(home, 0o770);
        options.fs.readAcl = async () => {
          if (acl === undefined) throw new Error("unavailable");
          return acl;
        };
        expect(failure(await load().sandbox(sandbox))).toBe("policy_violation");
        if (calls.length !== 0) expect.unreachable();
      });
    }

    it("Linux permits the provisioned ACL mask only on workspace and assignment home", async () => {
      const { workspace, home, project, data, routes, load } = profile;
      for (const dir of [home, workspace, data]) chmodSync(dir, 0o770);
      const translator = load();
      success(await translator.sandbox(sandbox));
      chmodSync(join(project, "runs/run/home"), 0o750);
      expect(failure(await translator.sandbox(sandbox))).toBe("policy_violation");
      routes[`/networks/${networkId}`] = resourceNetwork;
      expect(failure(await translator.resource(resource))).toBe("policy_violation");
    });
  });

  for (const kind of ["sandbox", "resource"] as const) {
    it(`${kind} rechecks mounts after daemon calls`, async () => {
      const { project, home, data, options, routes, load } = profile;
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
      expect(failure(result)).toBe("policy_violation");
    });
  }

  for (const [reason, patch] of [
    ["a foreign run", { Labels: { ...network.Labels, "factory.run_id": "other" } }],
    ["another instance", { Labels: { ...network.Labels, "factory.instance": "other" } }],
    ["a different network ID", { Id: probe }],
    ["an effective gateway", { IPAM: { Config: [{ Gateway: "<nil>" }] } }],
    ["an external network", { Internal: false }],
  ] as const) {
    it(`${reason} cannot supply sandbox networking`, async () => {
      const { routes, load, calls } = profile;
      routes[`/networks/${networkId}`] = { ...network, ...patch };
      if ((await load().sandbox(sandbox)).ok !== false) expect.unreachable();
      if (!calls.some((c) => c.path === `/networks/${networkId}`)) expect.unreachable();
      if (!calls.every((c) => !c.path.startsWith("/containers/create"))) expect.unreachable();
    });
  }

  it("the daemon must confirm the approved digest", async () => {
    const { routes, load } = profile;
    routes[`/images/${encodeURIComponent(image)}/json`] = { Id: imageId, RepoDigests: [] };
    expect(failure(await load().sandbox(sandbox))).toBe("image_digest_mismatch");
  });

  it("local tags cannot move past an expected immutable ID", async () => {
    const { load, options } = profile;
    options.imagePolicy = {
      mode: "local_dev",
      localTrustedImages: { "sandbox-base": { tag: "base:local", expectedImageId: `sha256:${probe}` } },
    };
    expect(failure(await load().sandbox(localSandbox))).toBe("image_digest_mismatch");
  });

  it("a malformed image inspection is not a missing image", async () => {
    const { routes, load } = profile;
    routes[`/images/${encodeURIComponent(image)}/json`] = {};
    expect(failure(await load().sandbox(sandbox))).toBe("io");
  });

  // Why: the daemon's own AppArmor profile applies only while no other one is named.
  it("a host with AppArmor gets the same request", async () => {
    const { routes, load } = profile;
    routes["/info"] = { ID: "engine", SecurityOptions: ["name=seccomp", "name=apparmor"] };
    const body = success(await load().sandbox(sandbox));
    expect(body.HostConfig.SecurityOpt).toStrictEqual(["no-new-privileges:true", security]);
  });

  it("a run's token never enters ownership labels", async () => {
    const { load } = profile;
    const body = success(await load().sandbox({ ...sandbox, env: { FACTORY_RUN_TOKEN: "canary" } }));
    expect(body.Env).toStrictEqual(["FACTORY_RUN_TOKEN=canary"]);
    if (JSON.stringify(body.Labels).includes("canary")) expect.unreachable();
  });

  it("a one-shot command and an exec go through the entrypoint with an allowlisted environment", async () => {
    const translate = profile.load();
    const argv = ["node", "--version"];
    const oneshot = success(await translate.sandbox({ ...sandbox, oneshotCommand: argv }));
    expect(oneshot.Entrypoint).toStrictEqual([entry]);
    expect(oneshot.Cmd).toStrictEqual(argv);

    const state: Extract<ContainerState, { status: "running" }> = {
      status: "running",
      operationId: "op",
      handle: { id: probe, name: "container", scope, imageId },
      context: {
        kind: "sandbox",
        scope,
        profileClass: sandbox.profileClass,
        provider: sandbox.provider,
        hasOutputScanner: false,
      },
    };
    const body = success(translate.exec(state, { argv }));
    expect(body.Cmd).toStrictEqual([entry, ...argv]);
    if (body.User !== "10001:10001") expect.unreachable();
    if (body.Privileged !== false) expect.unreachable();
    expect(failure(translate.exec(state, { argv, env: { PATH: "/tmp" } }))).toBe("policy_violation");
  });

  it("resource exec keeps the image user and refuses privilege", () => {
    const { load } = profile;
    const state: Extract<ContainerState, { status: "running" }> = {
      status: "running",
      operationId: "setup",
      handle: { id: probe, name: "db", scope: resource.scope, imageId },
      context: { kind: "resource", scope: resource.scope },
    };
    const body = success(load().exec(state, { argv: ["status"] }));
    if (body.Privileged !== false) expect.unreachable();
    if ("User" in body) expect.unreachable();
    expect(body.Cmd).toStrictEqual(["status"]);
  });

  it("a resource cannot use a sandbox network even in the same project", async () => {
    expect(failure(await profile.load().resource(resource))).toBe("policy_violation");
  });

  it("resources require a healthy daemon with seccomp support", async () => {
    const { routes, load } = profile;
    routes[`/networks/${networkId}`] = resourceNetwork;
    routes["/info"] = { ID: "engine", SecurityOptions: [] };
    expect(failure(await load().resource(resource))).toBe("unsupported");
    routes["/version"] = {};
    expect(failure(await load().resource(resource))).toBe("io");
  });

  it("resources bind only project data and publish only to loopback", async () => {
    const { routes, load, data } = profile;
    routes[`/networks/${networkId}`] = resourceNetwork;
    const body = success(await load().resource(resource));
    expect(body).toStrictEqual({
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

  it("an explicit undefined limit cannot erase a mandatory ceiling", async () => {
    const { load, calls } = profile;
    const input = { ...sandbox };
    Object.assign(input, { limits: { memoryBytes: undefined } });
    expect(failure(await load().sandbox(input))).toBe("invalid_spec");
    if (calls.length !== 0) expect.unreachable();
  });

  it("a proxy cannot replace a validated environment during translation", async () => {
    const { load, calls } = profile;
    const input = new Proxy(sandbox, {
      get(target, key, receiver) {
        return key === "env" ? { PATH: "/tmp" } : Reflect.get(target, key, receiver);
      },
    });
    expect(failure(await load().sandbox(input))).toBe("invalid_spec");
    if (calls.length !== 0) expect.unreachable();
  });

  // Why: the request must be copied before it is checked, or the checked mount is not the one used.
  it("a resource mount cannot replace itself while it is being checked", async () => {
    const { routes, load } = profile;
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
    expect(failure(await load().resource({ ...resource, mounts }))).toBe("invalid_spec");
  });

  it("uncloneable nested inputs return a typed error before transport", async () => {
    const { load, calls } = profile;
    expect(failure(await load().resource({ ...resource, limits: new Proxy(resource.limits, {}) }))).toBe(
      "invalid_spec",
    );
    if (calls.length !== 0) expect.unreachable();
  });

  it("an image policy cannot hold unknown fields or trust another class of image", () => {
    const { options } = profile;
    const entry = { tag: "base:local" };
    for (const localTrustedImages of [
      { "sandbox-base": { ...entry, expectedId: imageId } },
      { "sandbox-base": entry, "sandbox-claude": { tag: "claude:local" } },
      { "sandbox-claude": entry },
    ]) {
      const imagePolicy = structuredClone(local);
      Object.assign(imagePolicy, { localTrustedImages });
      expect(failure(docker.dockerProfile({ ...options, imagePolicy }))).toBe("invalid_spec");
    }
    const imagePolicy = structuredClone(manifest);
    Object.assign(imagePolicy, { approvedDigests: { "sandbox-base": [image], "sandbox-codex": [] } });
    expect(failure(docker.dockerProfile({ ...options, imagePolicy }))).toBe("invalid_spec");
  });

  it("scanner inspection cannot change the approved environment", async () => {
    const { load, calls } = profile;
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
    expect(failure(await load().sandbox({ ...sandbox, env, outputScanner }))).toBe("invalid_spec");
    if (calls.length !== 0) expect.unreachable();
  });

  it("inspecting a scanner cannot switch the image after approval", async () => {
    class Scanner {
      overlapBytes = 32;
      get scan() {
        input.image = "other:local";
        return () => ({ kind: "clean" as const });
      }
    }
    const input = { ...localSandbox, outputScanner: new Scanner() };
    const { load: localProfile, routes, options } = profile;
    options.imagePolicy = local;
    routes["/images/other%3Alocal/json"] = { Id: `sha256:${probe}` };
    if (success(await localProfile().sandbox(input)).Image !== imageId) expect.unreachable();
  });
});
