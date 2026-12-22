import { isAbsolute } from "node:path";
import { types } from "node:util";
import {
  type ContainerState,
  type ExecSpec,
  type ImageClassPolicy,
  type ResourceContainerSpec,
  type ResourceLimits,
  SAFE_ID,
  type SandboxCreateSpec,
  transitionContainer,
} from "@acharapakha/factory-ports/container-runtime";
import { mounts, validPolicy, verifyImage, verifyNetwork } from "./checks.ts";
import { healthCheck } from "./health.ts";
import { violation } from "./ownership.ts";
import { digest, invalid, loadProfile } from "./profile.ts";
import { skillsTarget, verifySkills } from "./skills.ts";
import { type Client, connect, type DockerEngineOptions, fail, ok } from "./transport.ts";

export interface DockerProfileOptions extends DockerEngineOptions {
  readonly profileDir: string;
  readonly dataRoot: string;
  readonly instanceId: string;
  readonly imagePolicy: ImageClassPolicy;
}

// PID 1. It waits on a pipe that never ends, and Bash collects every process whose parent is gone. Node does
// not, so each command that was ended would leave dead entries until the process limit blocks the sandbox.
const keeper = [
  "bash",
  "-c",
  "trap 'exit 0' TERM INT; exec 3<> <(:); : > /tmp/.keeper-ready; while :; do read -r -u 3 _; done",
];
const environment = (env: Readonly<Record<string, string>> = {}) =>
  Object.keys(env)
    .sort()
    .map((key) => `${key}=${env[key]}`);

function limits({ pids, memoryBytes, cpus, shmBytes }: ResourceLimits) {
  if (![pids, memoryBytes, shmBytes].every(Number.isSafeInteger)) return invalid("limits");
  const NanoCpus = cpus * 1e9;
  return Number.isSafeInteger(NanoCpus) && NanoCpus > 0
    ? ok({ PidsLimit: pids, Memory: memoryBytes, MemorySwap: memoryBytes, NanoCpus, ShmSize: shmBytes })
    : invalid("limits.cpus");
}

type SandboxData = Omit<SandboxCreateSpec, "outputScanner">;

// Detach request data before the port inspects callbacks, streams or signals.
// Those opaque objects can run caller code and cannot be structured-cloned.
function snapshot<T extends object>(input: T, opaque: readonly (keyof T)[]): T {
  if (types.isProxy(input)) throw new TypeError();
  const proto = Object.getPrototypeOf(input);
  if (proto !== null && proto !== Object.prototype) throw new TypeError();
  for (const key of Reflect.ownKeys(input)) {
    const field = Object.getOwnPropertyDescriptor(input, key);
    if (typeof key !== "string" || !field?.enumerable || !("value" in field)) throw new TypeError();
  }
  const data = { ...input };
  for (const key of opaque) delete data[key];
  const copy = structuredClone(data);
  for (const key of opaque) {
    if (Object.hasOwn(input, key)) {
      if (types.isProxy(input[key])) throw new TypeError();
      copy[key] = input[key];
    }
  }
  return copy;
}

function identity(instance: string, spec: SandboxData | ResourceContainerSpec, now: number) {
  const { scope, networkId } = spec;
  return {
    Labels: {
      "factory.managed": "true",
      "factory.instance": instance,
      "factory.project_id": scope.projectId,
      "factory.kind": scope.kind,
      "factory.operation_id": spec.operationId,
      "factory.spec_digest": digest(spec),
      "factory.created_at_ms": String(now),
      ...("profileClass" in spec
        ? {
            "factory.profile_class": spec.profileClass,
            "factory.run_id": spec.scope.runId,
            "factory.assignment_id": spec.scope.assignmentId,
          }
        : { "factory.resource_id": spec.scope.resourceId }),
    },
    NetworkingConfig: { EndpointsConfig: { [networkId]: {} } },
  };
}

/** Prepare Engine request bodies. The runtime owns create, read-back and start. */
export function dockerProfile(options: DockerProfileOptions) {
  const { instanceId, dataRoot, profileDir, now = Date.now } = options;
  if (typeof instanceId !== "string" || !SAFE_ID.test(instanceId)) return invalid("instanceId");
  if (
    typeof dataRoot !== "string" ||
    !isAbsolute(dataRoot) ||
    dataRoot.split("/").some((part) => part.endsWith(".sock") || part === "..")
  )
    return invalid("dataRoot");
  let imagePolicy: ImageClassPolicy;
  try {
    imagePolicy = structuredClone(options.imagePolicy);
    if (!validPolicy(imagePolicy)) return invalid("imagePolicy");
  } catch {
    return invalid("imagePolicy");
  }
  const loaded = loadProfile(profileDir);
  if (!loaded.ok) return loaded;
  const { profile, strict, agy } = loaded.value;
  const check = healthCheck(options);
  const ceiling = {
    pids: profile.limits.pids,
    cpus: profile.limits.cpus,
    memoryBytes: parseInt(profile.limits.memory, 10) * 2 ** 30,
    shmBytes: parseInt(profile.limits.shm, 10) * 2 ** 20,
  };

  async function network(spec: SandboxData | ResourceContainerSpec) {
    if (!/^[a-f0-9]{64}$/.test(spec.networkId)) return invalid("networkId");
    const connection = await connect(options);
    if (!connection.ok) return connection;
    const verified = await verifyNetwork(connection.value, instanceId, spec.networkId, spec.scope);
    return verified.ok ? connection : verified;
  }

  async function security(client: Client) {
    const health = await check(client);
    if (!health.ok) return health;
    if (health.value.status !== "ok" || !health.value.security.seccomp)
      return fail({ kind: "unsupported", capability: "seccomp", reason: "seccomp required" });
    return ok(health.value.security);
  }

  async function sandbox(input: SandboxCreateSpec) {
    let spec: SandboxData;
    try {
      const request = snapshot(input, ["outputScanner"]);
      const checked = transitionContainer({ status: "absent" }, { type: "create_sandbox", spec: request, imagePolicy });
      if (!checked.ok) return checked;
      // Keep callbacks out of the data snapshot and its digest.
      const { outputScanner: _scanner, ...data } = request;
      spec = data;
    } catch {
      return invalid("spec");
    }
    const { scope, profileClass, networkId, oneshotCommand } = spec;
    const requested = { ...ceiling, ...spec.limits };
    if (
      requested.pids > ceiling.pids ||
      requested.cpus > ceiling.cpus ||
      requested.memoryBytes > ceiling.memoryBytes ||
      requested.shmBytes > ceiling.shmBytes
    )
      return violation("limits", "sandbox limits can only be tightened");
    const quota = limits(requested);
    if (!quota.ok) return quota;
    const run = `runs/${scope.runId}`;
    const paths = [{ path: `${run}/home/${scope.assignmentId}`, target: "/home/sandbox", readOnly: false }];
    if (spec.workspace !== "none")
      paths.unshift({
        path: `${run}/workspace`,
        target: "/workspace",
        readOnly: spec.workspace === "read_only_clone",
      });
    if (spec.skills) paths.push({ path: `${run}/skills`, target: skillsTarget, readOnly: true });
    // Reject invalid paths before transport, then recheck after all daemon I/O.
    const verifyMounts = async () => {
      const binds = await mounts(dataRoot, scope, paths, options.fs?.readAcl);
      const skills = binds.ok && (await verifySkills(binds.value, spec.skills));
      return skills && !skills.ok ? skills : binds;
    };
    const initial = await verifyMounts();
    if (!initial.ok) return initial;
    const connection = await network(spec);
    if (!connection.ok) return connection;
    const image = await verifyImage(connection.value, imagePolicy, spec);
    if (!image.ok) return image;
    const health = await security(connection.value);
    if (!health.ok) return health;
    const { appArmor, appArmorProfilesLoaded } = health.value;
    const exceptions = profileClass === "sandbox-agy";
    if (exceptions && appArmor && !appArmorProfilesLoaded.includes("sandbox-agy"))
      return fail({
        kind: "apparmor_profile_missing",
        profile: "sandbox-agy",
        reason: "load with sudo apparmor_parser -r -W images/sandbox-agy/apparmor",
      });
    const retain = (path: string) => !exceptions || !path.startsWith("/proc/");
    const binds = await verifyMounts();
    if (!binds.ok) return binds;
    // Provider entrypoints accept only their launcher, so only the fixed keeper bypasses them.
    const rewrite = oneshotCommand === undefined && Object.hasOwn(profile.providerLaunch, profileClass);
    return ok({
      ...identity(instanceId, spec, now()),
      Image: image.value,
      Hostname: profile.hostname,
      User: profile.user,
      Entrypoint: [rewrite ? "/usr/local/bin/sandbox-rewrite" : profile.entrypoint],
      Cmd: oneshotCommand ?? [...keeper],
      Env: environment(spec.env),
      HostConfig: {
        ...quota.value,
        NetworkMode: networkId,
        Privileged: false,
        CapDrop: [...profile.capDrop],
        CapAdd: [],
        ReadonlyRootfs: profile.readOnlyRootFilesystem,
        Tmpfs: Object.fromEntries(profile.tmpfs.map((m) => [m.target, m.options])),
        SecurityOpt: [
          "no-new-privileges:true",
          `seccomp=${exceptions ? agy : strict}`,
          ...(exceptions && appArmor ? ["apparmor=sandbox-agy"] : []),
        ],
        MaskedPaths: profile.runtimeMounts.masked.filter(retain),
        ReadonlyPaths: profile.runtimeMounts.readOnly.filter(retain),
        LogConfig: { Type: "none" },
        Mounts: binds.value,
      },
    });
  }

  async function resource(input: ResourceContainerSpec) {
    let spec: ResourceContainerSpec;
    try {
      spec = structuredClone(input);
      const checked = transitionContainer({ status: "absent" }, { type: "create_resource", spec });
      if (!checked.ok) return checked;
    } catch {
      return invalid("spec");
    }
    const quota = limits(spec.limits);
    if (!quota.ok) return quota;
    const ports: Record<string, { HostIp: string; HostPort: string }[]> = {};
    for (const port of spec.loopbackPorts ?? []) {
      const key = `${port.containerPort}/tcp`;
      ports[key] ??= [];
      ports[key].push({ HostIp: "127.0.0.1", HostPort: String(port.hostPort ?? "") });
    }
    const paths = (spec.mounts ?? []).map((m) => ({
      path: `resources/${spec.scope.resourceId}/${m.relativeSubpath}`,
      target: m.target,
      readOnly: m.readOnly,
    }));
    const initial = await mounts(dataRoot, spec.scope, paths);
    if (!initial.ok) return initial;
    const connection = await network(spec);
    if (!connection.ok) return connection;
    const health = await security(connection.value);
    if (!health.ok) return health;
    const binds = await mounts(dataRoot, spec.scope, paths);
    if (!binds.ok) return binds;
    return ok({
      ...identity(instanceId, spec, now()),
      Image: spec.image,
      ...(spec.command && { Cmd: spec.command }),
      Env: environment(spec.env),
      ExposedPorts: Object.fromEntries(Object.keys(ports).map((key) => [key, {}])),
      HostConfig: {
        ...quota.value,
        NetworkMode: spec.networkId,
        Privileged: false,
        CapDrop: ["ALL"],
        CapAdd: [],
        SecurityOpt: ["no-new-privileges:true", `seccomp=${strict}`],
        Mounts: binds.value,
        PortBindings: ports,
      },
    });
  }

  function exec(state: Extract<ContainerState, { status: "running" }>, cmd: ExecSpec) {
    try {
      const request = snapshot(cmd, ["outputScanner", "signal", "stdin"]);
      const checked = transitionContainer(state, { type: "exec", cmd: request });
      if (!checked.ok) return checked;
      if (checked.value.status !== "running") return invalid("state");
      const { argv, env, workdir, stdin } = request;
      const isSandbox = checked.value.context.kind === "sandbox";
      return ok({
        Cmd: isSandbox ? [profile.entrypoint, ...argv] : argv,
        ...(isSandbox && { User: profile.user }),
        Privileged: false,
        Env: environment(env),
        ...(workdir !== undefined && { WorkingDir: workdir }),
        AttachStdin: stdin !== undefined,
        AttachStdout: true,
        AttachStderr: true,
        Tty: false,
      });
    } catch {
      return invalid("cmd");
    }
  }
  return ok({ sandbox, resource, exec });
}
