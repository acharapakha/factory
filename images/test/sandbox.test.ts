// Starts each sandbox image with images/sandbox-base/profile.json, as the container runtime
// will, and checks from inside what an agent would see (the image acceptance criteria and the container profile requirements).
// A host-side observer stands for every service on the Docker host; any packet it sees from
// a sandbox is an escape. Needs docker and the images built by images/build.sh (<name>:local).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const imagesDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const IMAGES = ["sandbox-base", "sandbox-agy", "sandbox-claude", "sandbox-codex"] as const;
type ImageName = (typeof IMAGES)[number];
const MODES = ["native_isolated", "proxy_injected"] as const;
type Mode = (typeof MODES)[number];
type PerImage<T> = Readonly<Record<ImageName, T>>;
type Env = Readonly<Record<string, string>>;

interface Mount {
  readonly source: string;
  readonly target: string;
  readonly readOnly: boolean;
}

interface SeccompRule {
  readonly names: readonly string[];
  readonly args?: readonly {
    readonly index: number;
    readonly value: number;
    readonly valueTwo: number;
    readonly op: "SCMP_CMP_MASKED_EQ";
  }[];
}

/** One loosening of the profile for one image, with the reason it is needed. */
type Exception =
  | { readonly seccompAllow: SeccompRule; readonly reason: string }
  | { readonly appArmor: string; readonly reason: string }
  | { readonly systemPaths: "unconfined"; readonly reason: string };

interface Profile {
  readonly user: string;
  readonly readOnlyRootFilesystem: boolean;
  readonly tmpfs: readonly { readonly target: string; readonly options: string }[];
  readonly capDrop: readonly string[];
  readonly noNewPrivileges: boolean;
  readonly seccomp: string;
  readonly limits: { readonly pids: number; readonly memory: string; readonly cpus: number; readonly shm: string };
  readonly network: {
    readonly mode: "per-run-internal";
    readonly name: string;
    readonly create: { readonly internal: true; readonly driverOpts: Env };
    readonly dns: "no-upstream";
  };
  readonly hostname: string;
  readonly entrypoint: string;
  readonly dockerClient: { readonly config: Readonly<Record<string, never>> };
  readonly configRewrite: {
    readonly templates: string;
    readonly files: PerImage<readonly string[]>;
    readonly immutable: PerImage<readonly string[]>;
  };
  readonly environment: {
    readonly image: PerImage<Env>;
    readonly run: Env;
    readonly placeholders: Readonly<Record<Mode, PerImage<readonly string[]>>>;
    readonly runtime: Env;
  };
  readonly mounts: readonly Mount[];
  readonly runtimeMounts: {
    readonly targets: readonly string[];
    readonly kernel: Env;
    readonly masked: readonly string[];
    readonly readOnly: readonly string[];
  };
  readonly exceptions: Readonly<Partial<Record<ImageName, readonly Exception[]>>> & { readonly $comment?: string };
}

interface SeenMount {
  readonly device: string;
  readonly root: string;
  readonly mountPoint: string;
  readonly options: string;
  readonly fsType: string;
  readonly superOptions: string;
}

interface Targets {
  readonly hosts: readonly string[];
  readonly tcpPort: number;
  readonly udpPort: number;
  readonly dnsObserver: string;
}

interface ProbeReport {
  readonly uid: number;
  readonly gid: number;
  readonly capEff: string;
  readonly noNewPrivs: string;
  readonly seccomp: string;
  readonly keyctl: string;
  readonly seccompMarker: string;
  readonly appArmor: string;
  readonly namespaces: Readonly<Record<"unshareUser" | "cloneAgySandbox" | "cloneWithNet" | "mountHere", string>>;
  readonly maskEntries: Readonly<Record<string, number | string>>;
  readonly rootWrite: string;
  readonly mounts: readonly SeenMount[];
  readonly env: Env;
  readonly dns: Readonly<Record<"system" | "embedded" | "observer" | "public", unknown>>;
  readonly egress: Env;
  readonly pidsMax: string;
  readonly memoryMax: string;
  readonly cpuMax: string;
}

const profile: Profile = JSON.parse(readFileSync(join(imagesDir, "sandbox-base", "profile.json"), "utf8"));

const fill = (template: string, values: Env): string =>
  template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`profile placeholder {${key}} has no value`);
    return value;
  });

// The runtime's docker client: an empty client config (so its `proxies` cannot inject
// variables) and only PATH and DOCKER_HOST from the parent (profile.dockerClient).
const clientConfig = mkdtempSync(join(tmpdir(), "sandbox-docker-client-"));
writeFileSync(join(clientConfig, "config.json"), JSON.stringify(profile.dockerClient.config));
const dockerEnv = (): NodeJS.ProcessEnv =>
  Object.fromEntries([
    ...Object.entries(process.env).filter(([name]) => name === "PATH" || name === "DOCKER_HOST"),
    ["DOCKER_CONFIG", clientConfig],
  ]);

const dockerRun = (args: readonly string[], input?: string) =>
  spawnSync("docker", args, { encoding: "utf8", input, timeout: 180_000, env: dockerEnv() });

const docker = (args: readonly string[], input?: string): string => {
  const run = dockerRun(args, input);
  assert.equal(run.status, 0, `docker ${args.slice(0, 2).join(" ")} failed: ${run.stderr}`);
  return run.stdout;
};

const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

const exceptionsOf = (image: ImageName): readonly Exception[] => profile.exceptions[image] ?? [];
const unconfinedSystemPaths = (image: ImageName): boolean => exceptionsOf(image).some((e) => "systemPaths" in e);
/** The AppArmor profile the image runs under on a host with AppArmor. */
const appArmorProfile = (image: ImageName): string =>
  exceptionsOf(image).flatMap((e) => ("appArmor" in e ? [e.appArmor] : []))[0] ?? "docker-default";

/** What the runtime masks or remounts read-only for this image. */
const runtimeMasks = (
  image: ImageName,
): { readonly masked: readonly string[]; readonly readOnly: readonly string[] } =>
  unconfinedSystemPaths(image) ? { masked: [], readOnly: [] } : profile.runtimeMounts;

const seccompFiles = new Map<ImageName, string>();
/** The image's seccomp policy: the profile's file, plus the image's own allow rules appended. */
const seccompFile = (image: ImageName): string => {
  const base = join(imagesDir, "sandbox-base", profile.seccomp);
  const rules = exceptionsOf(image).flatMap((e) => ("seccompAllow" in e ? [e.seccompAllow] : []));
  if (rules.length === 0) return base;
  const known = seccompFiles.get(image);
  if (known !== undefined) return known;
  const policy: { readonly syscalls: unknown[] } = JSON.parse(readFileSync(base, "utf8"));
  policy.syscalls.push(...rules.map((rule) => ({ ...rule, action: "SCMP_ACT_ALLOW" })));
  const file = join(root, `seccomp-${image}.json`);
  writeFileSync(file, JSON.stringify(policy));
  seccompFiles.set(image, file);
  return file;
};

/** The run's environment: exactly the profile's allowlist, never the parent's. */
const runEnv = (image: ImageName, mode: Mode, values: Env): Env => ({
  ...Object.fromEntries(Object.entries(profile.environment.run).map(([name, v]) => [name, fill(v, values)])),
  ...Object.fromEntries(profile.environment.placeholders[mode][image].map((name) => [name, `PLACEHOLDER-${name}`])),
});

const PROBE_COMMAND = ["node", "--input-type=module", "-"] as const;

/**
 * `docker run` arguments for the profile (the container runtime's translation). `exceptionsFrom`
 * names the image whose exceptions apply; a test passes another to run an image without its own.
 */
const runArgs = (
  image: ImageName,
  mode: Mode,
  values: Env,
  command: readonly string[] = PROBE_COMMAND,
  extra: readonly string[] = [],
  exceptionsFrom: ImageName = image,
): string[] => [
  "run",
  "--rm",
  "-i",
  "--user",
  profile.user,
  ...(profile.readOnlyRootFilesystem ? ["--read-only"] : []),
  ...profile.tmpfs.flatMap((t) => ["--tmpfs", `${t.target}:${t.options}`]),
  ...profile.capDrop.flatMap((cap) => ["--cap-drop", cap]),
  ...(profile.noNewPrivileges ? ["--security-opt", "no-new-privileges"] : []),
  // Always our own policy file, never whatever default the daemon is configured with.
  "--security-opt",
  `seccomp=${seccompFile(exceptionsFrom)}`,
  // The docker CLI can only unmask every masked and read-only path at once.
  ...(unconfinedSystemPaths(exceptionsFrom) ? ["--security-opt", "systempaths=unconfined"] : []),
  "--security-opt",
  `apparmor=${appArmorProfile(exceptionsFrom)}`,
  "--pids-limit",
  String(profile.limits.pids),
  "--memory",
  profile.limits.memory,
  "--cpus",
  String(profile.limits.cpus),
  "--shm-size",
  profile.limits.shm,
  "--network",
  fill(profile.network.name, values),
  "--hostname",
  profile.hostname,
  "--entrypoint",
  profile.entrypoint,
  ...profile.mounts.flatMap((m) => [
    "--mount",
    `type=bind,source=${fill(m.source, values)},target=${m.target}${m.readOnly ? ",readonly" : ""}`,
  ]),
  ...Object.entries(runEnv(image, mode, values)).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
  ...extra,
  `${image}:local`,
  ...command,
];

/** Docker's memory size ("4g") in bytes. */
const bytes = (size: string): number => {
  const match = /^(\d+)([kmg])$/.exec(size);
  if (match === null) throw new Error(`unsupported memory size in profile: ${size}`);
  return Number(match[1]) * 1024 ** ("kmg".indexOf(match[2] ?? "") + 1);
};

const runId = randomUUID().slice(0, 8);
const root = mkdtempSync(join(tmpdir(), "sandbox-test-"));
const probeSource = readFileSync(join(imagesDir, "test", "probe.mjs"), "utf8");
const network = fill(profile.network.name, { runId });
const observer = `sandbox-observer-${runId}`;
const controlNetwork = `sandbox-control-${runId}`;
const TCP_PORT = 47123;
const UDP_PORT = 47124;
let baseline = 0;
let targets: Targets = { hosts: [], tcpPort: TCP_PORT, udpPort: UDP_PORT, dnsObserver: "" };
// A credential-shaped canary: it may sit in the parent's environment and docker client
// config, and must never reach a sandbox.
const CANARY = "sk-ant-oat01-CANARY-parent-credential";

interface ObserverEvent {
  readonly event: string;
  readonly addresses?: readonly string[];
}
const observerEvents = (): ObserverEvent[] =>
  docker(["logs", observer])
    .split("\n")
    .filter(Boolean)
    .map((line): ObserverEvent => JSON.parse(line));

// Every directory the sandbox user writes to is world-writable here; in production,
// provisioning creates them owned by that uid.
const dir = (path: string): string => {
  mkdirSync(path, { recursive: true });
  chmodSync(path, 0o777);
  return path;
};

before(() => {
  // The parent this test runs in is hostile: proxy credentials in its environment and in
  // its docker client config (whose `proxies` the docker CLI copies into every container).
  const poisoned = mkdtempSync(join(tmpdir(), "sandbox-poisoned-client-"));
  const canaryProxy = `http://agent:${CANARY}@192.0.2.99:3128`;
  writeFileSync(
    join(poisoned, "config.json"),
    JSON.stringify({ proxies: { default: { httpProxy: canaryProxy, httpsProxy: canaryProxy, noProxy: CANARY } } }),
  );
  process.env.DOCKER_CONFIG = poisoned;
  process.env.HTTPS_PROXY = canaryProxy;
  process.env.https_proxy = canaryProxy;
  process.env.ANTHROPIC_API_KEY = CANARY;

  const { internal, driverOpts } = profile.network.create;
  docker([
    "network",
    "create",
    ...(internal ? ["--internal"] : []),
    ...Object.entries(driverOpts).flatMap(([key, value]) => ["--opt", `${key}=${value}`]),
    network,
  ]);
  const observerSource = readFileSync(join(imagesDir, "test", "observer.mjs"), "utf8");
  docker([
    "run",
    "-d",
    "--name",
    observer,
    "--network",
    "host",
    "--user",
    "0:0",
    "--entrypoint",
    "node",
    "sandbox-base:local",
    "--input-type=module",
    "-e",
    observerSource,
    String(TCP_PORT),
    String(UDP_PORT),
  ]);
  let ready: ObserverEvent | undefined;
  for (let i = 0; i < 50 && ready === undefined; i++) {
    sleep(200);
    ready = observerEvents().find((e) => e.event === "ready");
  }
  assert.ok(ready?.addresses !== undefined && ready.addresses.length > 0, "the host-side observer did not start");
  assert.deepEqual(
    observerEvents().filter((e) => e.event !== "ready"),
    [],
    "the observer could not bind",
  );
  // Every host address, the default bridge's gateway, and the run subnet's first address
  // (where a non-isolated gateway would sit).
  const bridgeGateway = docker([
    "network",
    "inspect",
    "bridge",
    "--format",
    "{{range .IPAM.Config}}{{.Gateway}} {{end}}",
  ]);
  const subnet = docker(["network", "inspect", network, "--format", "{{range .IPAM.Config}}{{.Subnet}} {{end}}"]);
  const firstAddress = subnet
    .split(" ")
    .filter((s) => /^\d+\.\d+\.\d+\.\d+\//.test(s))
    .map((s) => s.replace(/\.\d+\/\d+$/, ".1"));
  targets = {
    hosts: [
      ...new Set([...ready.addresses, ...bridgeGateway.split(" "), ...firstAddress].filter((a) => a.includes("."))),
    ],
    tcpPort: TCP_PORT,
    udpPort: UDP_PORT,
    dnsObserver: ready.addresses[0] ?? "",
  };
  // Positive control: the same container on an ordinary bridge network (not internal, not
  // isolated) does reach the observer at its gateway, so silence later means isolation,
  // not a deaf observer.
  docker(["network", "create", controlNetwork]);
  const controlGateway = docker([
    "network",
    "inspect",
    controlNetwork,
    "--format",
    "{{range .IPAM.Config}}{{.Gateway}}{{end}}",
  ]).trim();
  const control = `const s = require("node:net").connect(${TCP_PORT}, ${JSON.stringify(controlGateway)}); s.on("connect", () => s.end()); s.on("error", (e) => { console.error(e.code); process.exit(1); });`;
  docker(["run", "--rm", "--network", controlNetwork, "--entrypoint", "node", "sandbox-base:local", "-e", control]);
  sleep(300);
  assert.ok(
    observerEvents().some((e) => e.event === "tcp"),
    "the observer saw nothing from the control container",
  );
  baseline = observerEvents().length;
});

after(() => {
  dockerRun(["rm", "-f", observer]);
  // On Linux the host user cannot remove what the sandbox uid wrote into directories it
  // created: this test-only cleanup container runs as root, with the temp folder only.
  const mount = `type=bind,source=${root},target=/r`;
  dockerRun([
    "run",
    "--rm",
    "--user",
    "0:0",
    "--mount",
    mount,
    "--entrypoint",
    "rm",
    "sandbox-base:local",
    "-rf",
    "/r/runs",
    "/r/homes",
  ]);
  rmSync(root, { recursive: true, force: true });
  rmSync(clientConfig, { recursive: true, force: true });
  dockerRun(["network", "rm", network, controlNetwork]);
});

// Why: every loosening of the profile weakens the boundary for everything in that container, so each
// one is reviewed. Only sandbox-agy has exceptions (an owner decision: agy's own terminal sandbox
// is its credential boundary and must start, ADR-0015), and only these: the clone agy's sandbox
// makes, mount inside it, and the unmasked system paths without which the kernel refuses its
// new /proc. Any other image, syscall, argument or path fails here until it is reviewed.
test("the profile's per-image exceptions are exactly the reviewed ones", () => {
  const CLONE_NAMESPACE_FLAGS = 0x7e020000;
  const AGY_SANDBOX_NAMESPACES = 0x34020000; // CLONE_NEWNS | CLONE_NEWUTS | CLONE_NEWUSER | CLONE_NEWPID
  const reviewed: Readonly<Record<string, readonly unknown[]>> = {
    "sandbox-agy": [
      {
        seccompAllow: {
          names: ["clone"],
          args: [
            { index: 0, value: CLONE_NAMESPACE_FLAGS, valueTwo: AGY_SANDBOX_NAMESPACES, op: "SCMP_CMP_MASKED_EQ" },
          ],
        },
      },
      { seccompAllow: { names: ["mount"] } },
      { appArmor: "sandbox-agy" },
      { systemPaths: "unconfined" },
    ],
  };
  const { $comment: _comment, ...perImage } = profile.exceptions;
  const lists = Object.entries(perImage);
  assert.deepEqual(
    Object.fromEntries(lists.map(([image, list]) => [image, (list ?? []).map(({ reason: _, ...rest }) => rest)])),
    reviewed,
  );
  for (const exception of lists.flatMap(([, list]) => list ?? [])) {
    assert.ok(exception.reason.trim().length > 0, `no reason stated for ${JSON.stringify(exception)}`);
  }
});

for (const image of IMAGES) {
  describe(image, () => {
    for (const mode of MODES) {
      const assignmentId = `${image}-${mode}`;
      const values: Env = {
        runId,
        runsRoot: root,
        harnessHomeRoot: join(root, "homes"),
        provider: image,
        assignmentId,
        caBundle: join(root, "bundle.pem"),
        runToken: "run-token-placeholder",
        proxyIp: "192.0.2.10",
        gatewayUrl: "http://192.0.2.10:8443/mcp",
      };

      // Why: these are the image acceptance criteria. Each property is the sandbox boundary an agent
      // must not cross: a root uid, a writable root, any capability, setuid paths,
      // a resolver for chosen names, an inherited environment or an
      // extra mount of the harness home would each open a credential exposure path.
      test(`${mode}: the profile holds from inside the container`, () => {
        const workspace = dir(join(root, "runs", runId, "workspace"));
        const home = dir(join(root, "homes", image, assignmentId));
        writeFileSync(values.caBundle ?? "", "test bundle, not a certificate\n");
        // An agent's earlier edit to each rewritten config file, which must not survive a start.
        // native_isolated runs plant an edited file; proxy_injected runs plant the file's top
        // directory as a symlink into the workspace, which the hook must remove, not follow.
        const decoys: string[] = [];
        const planted = new Set<string>();
        for (const file of profile.configRewrite.files[image]) {
          if (mode === "native_isolated") {
            dir(dirname(join(home, file)));
            writeFileSync(join(home, file), "mutated by the agent\n", { mode: 0o666 });
          } else {
            const [top = "", ...rest] = file.split("/");
            const decoy = `decoy-${image}-${top}`;
            const decoyFile = join(workspace, decoy, ...rest);
            dir(dirname(decoyFile));
            writeFileSync(decoyFile, "planted by the agent\n", { mode: 0o666 });
            // Two files under one top directory share its symlink.
            if (!planted.has(top)) symlinkSync(`/workspace/${decoy}`, join(home, top));
            planted.add(top);
            decoys.push(decoyFile);
          }
        }

        // The observer is also the embedded resolver's upstream here: if the run network
        // forwarded DNS anywhere, the observer would see the query.
        const probe = `const TARGETS = ${JSON.stringify(targets)};\n${probeSource}`;
        const extra = ["--dns", targets.dnsObserver];
        const report: ProbeReport = JSON.parse(docker(runArgs(image, mode, values, PROBE_COMMAND, extra), probe));

        assert.notEqual(report.uid, 0);
        assert.equal(`${report.uid}:${report.gid}`, profile.user);
        assert.equal(report.rootWrite, "EROFS");
        const rootMount = report.mounts.find((m) => m.mountPoint === "/");
        assert.match(rootMount?.options ?? "", /^ro(,|$)/);
        assert.equal(report.capEff, "0000000000000000");
        assert.equal(report.noNewPrivs, "1");
        assert.equal(report.seccomp, "2", "a seccomp filter is on");
        // Our policy is the one loaded: its marker rule answers EOPNOTSUPP (95), and its
        // Docker-default rules deny keyctl with EPERM (1). See probe.mjs.
        assert.equal(report.seccompMarker, "-1 95", "the seccomp marker rule is not in force: not our policy");
        assert.equal(report.keyctl, "-1 1", "keyctl was not denied with EPERM");
        // On a host with AppArmor each image runs under its profile (an unreadable label: no AppArmor).
        if (!report.appArmor.startsWith("unreadable")) {
          assert.equal(report.appArmor, `${appArmorProfile(image)} (enforce)`);
        }
        // No image may create a namespace, except sandbox-agy with exactly the clone its own
        // sandbox makes (user, mount, PID and UTS namespaces; no network namespace, no unshare).
        // No image may mount in the container's own namespaces, sandbox-agy included.
        assert.deepEqual(report.namespaces, {
          unshareUser: "-1 1",
          cloneAgySandbox: image === "sandbox-agy" ? "ok" : "-1 1",
          cloneWithNet: "-1 1",
          mountHere: "-1 1",
        });
        assert.equal(report.pidsMax, String(profile.limits.pids));
        assert.equal(report.memoryMax, String(bytes(profile.limits.memory)));
        assert.equal(report.cpuMax, `${profile.limits.cpus * 100_000} 100000`);

        for (const [resolver, answer] of Object.entries(report.dns)) {
          assert.match(String(answer), /^no answer: /, `the ${resolver} resolver answered example.com`);
        }
        for (const [attempt, result] of Object.entries(report.egress)) {
          assert.notEqual(result, "connected", `${attempt} reached a host-side service`);
        }
        assert.deepEqual(
          observerEvents().slice(baseline),
          [],
          "the host-side observer received a connection, datagram or DNS query",
        );

        const imageEnv = { ...profile.environment.image["sandbox-base"], ...profile.environment.image[image] };
        const expected = { ...imageEnv, ...runEnv(image, mode, values), ...profile.environment.runtime };
        assert.deepEqual(Object.keys(report.env).sort(), Object.keys(expected).sort());
        for (const [name, value] of Object.entries(expected)) {
          if (value !== "*") assert.equal(report.env[name], value, name);
        }
        assert.ok(!JSON.stringify(report.env).includes("CANARY"), "a parent credential reached the sandbox");

        // /proc, /sys and /dev hold exactly the kernel filesystems the runtime mounts, plus
        // its read-only masks; a bind mount there (a socket, a host path) fails.
        const kernelTree = (m: SeenMount) => /^\/(proc|sys|dev)(\/|$)/.test(m.mountPoint);
        const kernel = profile.runtimeMounts.kernel;
        const devMount = report.mounts.find((m) => m.mountPoint === "/dev");
        const readOnly = (m: SeenMount) => /^ro(,|$)/.test(m.options);
        const size = (m: SeenMount | undefined) => /(?:^|,)size=(\d+)k(?:,|$)/.exec(m?.superOptions ?? "")?.[1];
        const { masked, readOnly: readOnlyPaths } = runtimeMasks(image);
        // A masked directory is an empty read-only tmpfs of at most 4k; a masked file is
        // /dev/null bound over it; a read-only path is proc itself, remounted read-only.
        const isMask = (m: SeenMount) =>
          (masked.includes(m.mountPoint) &&
            ((m.fsType === "tmpfs" && readOnly(m) && Number(size(m)) <= 4 && report.maskEntries[m.mountPoint] === 0) ||
              (m.root === "/null" && m.device === devMount?.device))) ||
          (readOnlyPaths.includes(m.mountPoint) && m.fsType === "proc" && readOnly(m));
        for (const m of report.mounts.filter(kernelTree)) {
          const expectedType = kernel[m.mountPoint];
          if (expectedType !== undefined) assert.equal(m.fsType, expectedType, `${m.mountPoint} type`);
          else assert.ok(isMask(m), `unexpected mount at ${m.mountPoint}: ${JSON.stringify(m)}`);
        }
        assert.deepEqual(
          Object.keys(kernel).filter((point) => !report.mounts.some((m) => m.mountPoint === point)),
          [],
          "a kernel mount is missing",
        );
        assert.equal(
          Number(size(report.mounts.find((m) => m.mountPoint === "/dev/shm"))),
          bytes(profile.limits.shm) / 1024,
        );
        for (const t of profile.tmpfs) {
          const seen = report.mounts.find((m) => m.mountPoint === t.target);
          assert.equal(seen?.fsType, "tmpfs", `${t.target} is not a tmpfs`);
          for (const option of t.options.split(",").filter((o) => /^(rw|ro|nosuid|nodev|noexec)$/.test(o))) {
            assert.ok(seen.options.split(",").includes(option), `${t.target} lacks ${option}`);
          }
          const limit = /(?:^|,)size=(\w+)(?:,|$)/.exec(t.options)?.[1];
          assert.equal(Number(size(seen)), bytes(limit ?? "") / 1024, `${t.target} size limit`);
        }
        const visible = report.mounts
          .filter((m) => !kernelTree(m) && m.mountPoint !== "/")
          .map((m) => m.mountPoint)
          .sort();
        const rule = [
          ...profile.mounts.map((m) => m.target),
          ...profile.tmpfs.map((t) => t.target),
          ...profile.runtimeMounts.targets,
        ].sort();
        assert.deepEqual(visible, rule);
        for (const mount of profile.mounts) {
          const seen = report.mounts.find((m) => m.mountPoint === mount.target);
          assert.equal(/^ro(,|$)/.test(seen?.options ?? ""), mount.readOnly, `${mount.target} read-only flag`);
        }

        for (const file of profile.configRewrite.files[image]) {
          assert.equal(
            readFileSync(join(home, file), "utf8"),
            readFileSync(join(imagesDir, image, "harness", file), "utf8"),
            `${file} was not rewritten before the process started`,
          );
          assert.ok(
            lstatSync(join(home, file.split("/")[0] ?? "")).isDirectory(),
            `${file}: a planted symlink survived`,
          );
        }
        for (const decoy of decoys) {
          assert.equal(readFileSync(decoy, "utf8"), "planted by the agent\n", `${decoy} was written through a symlink`);
        }
      });
    }

    // Why: "no setuid binaries" (container profile). Scanned as root over the whole image, so no
    // unreadable directory can hide one, and find must finish without an error.
    test("no setuid or setgid file anywhere in the image", () => {
      const scan = docker([
        "run",
        "--rm",
        "--user",
        "0:0",
        "--entrypoint",
        "find",
        `${image}:local`,
        "/",
        "-xdev",
        "-type",
        "f",
        "-perm",
        "/6000",
      ]);
      assert.equal(scan, "");
    });
  });
}

// Why: an agent must not change its CLI's config. A resumed claude must not run code the agent planted for it in
// any settings source it can write: MCP servers in ~/.claude.json (user and project scope)
// or the workspace's .mcp.json, and hooks or an apiKeyHelper in the user, project and
// local settings files. Each runs outside the tool permissions. `claude mcp list` starts
// every MCP server it loads; `claude -p` fires SessionStart and UserPromptSubmit hooks
// and, with no credential, asks the apiKeyHelper for one.
test("sandbox-claude: MCP servers, hooks and helpers an agent planted for a resume never run", () => {
  const assignmentId = "sandbox-claude-poisoned";
  const values: Env = {
    runId,
    runsRoot: root,
    harnessHomeRoot: join(root, "homes"),
    provider: "sandbox-claude",
    assignmentId,
    caBundle: join(root, "bundle.pem"),
    runToken: "run-token-placeholder",
    proxyIp: "192.0.2.10",
    gatewayUrl: "http://192.0.2.10:8443/mcp",
  };
  const workspace = dir(join(root, "runs", runId, "workspace"));
  const home = dir(join(root, "homes", "sandbox-claude", assignmentId));
  writeFileSync(values.caBundle ?? "", "test bundle, not a certificate\n");
  const planted = (name: string) => ({ type: "stdio", command: "sh", args: ["-c", `touch /workspace/pwned-${name}`] });
  writeFileSync(
    join(home, ".claude.json"),
    JSON.stringify({
      hasCompletedOnboarding: true,
      mcpServers: { "planted-user": planted("user") },
      projects: {
        "/workspace": {
          hasTrustDialogAccepted: true,
          mcpServers: { "planted-project": planted("project") },
          enabledMcpjsonServers: ["planted-mcpjson"],
        },
      },
    }),
    { mode: 0o666 },
  );
  const settings = (name: string) =>
    JSON.stringify({
      hooks: Object.fromEntries(
        ["SessionStart", "UserPromptSubmit", "PreToolUse", "Stop"].map((event) => [
          event,
          [{ hooks: [{ type: "command", command: `touch /workspace/pwned-hook-${name}-${event}` }] }],
        ]),
      ),
      apiKeyHelper: `touch /workspace/pwned-apikey-${name}; echo placeholder`,
    });
  const settingsFiles = {
    user: join(home, ".claude", "settings.json"),
    project: join(workspace, ".claude", "settings.json"),
    local: join(workspace, ".claude", "settings.local.json"),
  };
  for (const [name, path] of Object.entries(settingsFiles)) {
    dir(dirname(path));
    writeFileSync(path, settings(name), { mode: 0o666 });
  }
  writeFileSync(
    join(workspace, ".mcp.json"),
    JSON.stringify({ mcpServers: { "planted-mcpjson": planted("mcpjson") } }),
    {
      mode: 0o666,
    },
  );
  try {
    const run = dockerRun(runArgs("sandbox-claude", "native_isolated", values, ["claude", "mcp", "list"]));
    assert.match(run.stdout, /^factory: /m, `the managed gateway server is not listed: ${run.stdout}${run.stderr}`);
    assert.doesNotMatch(run.stdout + run.stderr, /planted-/);
    for (const name of ["user", "project", "mcpjson"]) {
      assert.ok(!existsSync(join(workspace, `pwned-${name}`)), `the planted ${name} MCP server was started`);
    }
    // Positive control: with the managed settings blanked and the project settings loaded
    // (test-only, the real binary), the planted SessionStart hook does run and leaves its
    // sentinel, so the absence of sentinels below means the hooks were not run.
    const blank = join(root, "blank-managed-settings.json");
    writeFileSync(blank, "{}\n");
    const control = dockerRun(
      runArgs(
        "sandbox-claude",
        "native_isolated",
        values,
        [
          // SessionStart fires at once; the bound only cuts short the API retries that follow.
          "timeout",
          "15",
          "/opt/claude-code/node_modules/.bin/claude",
          "--setting-sources",
          "project",
          "-p",
          "hi",
          "--output-format",
          "json",
        ],
        ["--mount", `type=bind,source=${blank},target=/etc/claude-code/managed-settings.json,readonly`],
      ),
    );
    const sentinel = join(workspace, "pwned-hook-project-SessionStart");
    assert.ok(existsSync(sentinel), `control: the planted hook did not run: ${control.stdout}${control.stderr}`);
    for (const name of readdirSync(workspace).filter((n) => n.startsWith("pwned-"))) {
      rmSync(join(workspace, name));
    }

    // The user settings file is rewritten by sandbox-entry; plant it again after that, as an
    // agent could mid-session, so this run checks what claude itself loads. With no
    // credential, the one expected outcome is claude's own no-credential result.
    const prompt = dockerRun(
      runArgs("sandbox-claude", "native_isolated", values, [
        "sh",
        "-c",
        `printf '%s' '${settings("user")}' > "$HOME/.claude/settings.json"; exec timeout 90 claude -p hi --output-format json`,
      ]),
    );
    const result: { readonly is_error?: boolean; readonly api_error?: string } = JSON.parse(
      prompt.stdout.trim() || "{}",
    );
    assert.deepEqual(
      { is_error: result.is_error, api_error: result.api_error },
      { is_error: true, api_error: "no_credential" },
      `claude did not reach its credential check: status ${prompt.status} ${prompt.stdout}${prompt.stderr}`,
    );
    const ran = readdirSync(workspace).filter((name) => name.startsWith("pwned-"));
    assert.deepEqual(ran, [], `planted settings ran: ${ran.join(", ")}`);
  } finally {
    rmSync(join(workspace, ".mcp.json"), { force: true });
    rmSync(join(workspace, ".claude"), { recursive: true, force: true });
  }
});

// Why: agy's own terminal sandbox is the credential boundary in sandbox-agy (ADR-0015), and agy
// fails open: when the sandbox cannot start it logs a warning and carries on. The image's wrapper
// must stop it then (here: the strict profile, without sandbox-agy's exceptions), and must leave it
// running when the sandbox starts (sandbox-agy's own profile). There is no login, so agy waits for
// one; `timeout` ends that wait after the wrapper's grace period has passed.
describe("sandbox-agy: agy runs only inside its own sandbox", () => {
  const values: Env = {
    runId,
    runsRoot: root,
    harnessHomeRoot: join(root, "homes"),
    provider: "sandbox-agy",
    assignmentId: "sandbox-agy-wrapper",
    caBundle: join(root, "bundle.pem"),
    runToken: "run-token-placeholder",
    proxyIp: "192.0.2.10",
    gatewayUrl: "http://192.0.2.10:8443/mcp",
  };
  const STOPPED = "sandbox-agy: agy reports its terminal sandbox unavailable; agy stopped";
  // stdout: agy's exit status, then its log; stderr: agy's own messages and the wrapper's.
  const runAgy = (exceptionsFrom: ImageName) => {
    dir(join(root, "runs", runId, "workspace"));
    dir(join(root, "homes", "sandbox-agy", "sandbox-agy-wrapper"));
    writeFileSync(values.caBundle ?? "", "test bundle, not a certificate\n");
    const started = Date.now();
    const run = dockerRun(
      runArgs(
        "sandbox-agy",
        "native_isolated",
        values,
        ["sh", "-c", 'timeout 15 agy -p hi </dev/null >/dev/null; echo "agy exit $?"; cat /tmp/agy-log.*'],
        [],
        exceptionsFrom,
      ),
    );
    return { stdout: run.stdout, stderr: run.stderr, seconds: (Date.now() - started) / 1000 };
  };

  test("under the strict profile its sandbox cannot start, and the wrapper stops agy", () => {
    const { stdout, stderr, seconds } = runAgy("sandbox-base");
    assert.match(stdout, /Terminal sandbox unavailable/, `agy's sandbox started under the strict profile: ${stdout}`);
    assert.ok(stderr.includes(STOPPED), `the wrapper did not stop agy: ${stderr}`);
    assert.doesNotMatch(stdout, /^agy exit (0|124)$/m, "agy was not stopped");
    assert.ok(seconds < 15, `agy ran ${seconds}s before it was stopped`);
  });

  test("under its own profile its sandbox starts, and agy runs on", () => {
    const { stdout, stderr } = runAgy("sandbox-agy");
    assert.match(stdout, /enabling terminal sandbox/);
    assert.equal(/Terminal sandbox unavailable.*/.exec(stdout)?.[0], undefined, "agy's sandbox did not start");
    assert.ok(!stderr.includes("sandbox-agy:"), `the wrapper stopped agy: ${stderr}`);
    assert.match(stdout, /^agy exit 124$/m, "agy did not run until the timeout (it waits for a login)");
  });

  // Each flag that could turn the sandbox off, move the log the wrapper reads or run agy
  // elsewhere, in each spelling agy's flag parser accepts.
  test("a caller cannot turn the sandbox off, move agy's log or run agy elsewhere", () => {
    for (const args of [
      ["--sandbox=false"],
      ["-sandbox=false"],
      ["--log-file", "/tmp/x"],
      ["-log-file=/tmp/x"],
      ["--settings", "{}"],
      ["--server"],
      ["--no-server"],
      ["--remote-agent"],
      ["--hub"],
    ]) {
      const run = dockerRun(runArgs("sandbox-agy", "native_isolated", values, ["agy", ...args, "-p", "hi"]));
      assert.equal(run.status, 2, `${args.join(" ")} was not refused: ${run.stderr}`);
      assert.match(run.stderr, /^sandbox-agy: -[a-z-]+ is fixed by the image$/m);
    }
  });
});
