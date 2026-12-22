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
import { isDeepStrictEqual } from "node:util";
import { Ajv2020 } from "ajv/dist/2020.js";

const imagesDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const IMAGES = ["sandbox-base", "sandbox-agy", "sandbox-claude", "sandbox-codex"] as const;
type ImageName = (typeof IMAGES)[number];
const MODES = ["native_isolated", "token_in_sandbox_exception", "proxy_injected"] as const;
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
    readonly valueTwo?: number;
    readonly op: "SCMP_CMP_MASKED_EQ" | "SCMP_CMP_EQ";
  }[];
}

/** One rule of the base seccomp policy, by its syscall and arguments, with tighter arguments. */
interface SeccompNarrowing {
  readonly names: readonly string[];
  readonly from: NonNullable<SeccompRule["args"]>;
  readonly to: NonNullable<SeccompRule["args"]>;
}

/** One change of the profile for one image, with the reason it is needed. */
type Exception =
  | { readonly seccompAllow: SeccompRule; readonly reason: string }
  | { readonly seccompNarrow: SeccompNarrowing; readonly reason: string }
  | { readonly appArmor: string; readonly reason: string }
  | { readonly unmaskPaths: string; readonly reason: string };

interface Profile {
  readonly version: 1;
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
  readonly nativeLoginTargets: {
    readonly "sandbox-codex": { readonly file: string };
    readonly "sandbox-agy": { readonly directories: readonly string[] };
  };
  readonly providerLaunch: Readonly<Record<"sandbox-claude" | "sandbox-codex", string>>;
  readonly dockerClient: { readonly config: Readonly<Record<string, never>> };
  readonly configRewrite: {
    readonly templates: string;
    readonly files: PerImage<readonly string[]>;
    readonly immutable: PerImage<readonly string[]>;
  };
  readonly environment: {
    readonly image: PerImage<Env>;
    readonly run: Env;
    readonly credentials: Readonly<Record<Mode, PerImage<readonly string[]>>>;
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
  readonly namespaces: {
    readonly unshareUser: string;
    readonly clones: Env;
    readonly untraced: Env;
    readonly clone3: string;
    readonly mountHere: string;
    readonly setupHere: Env;
    readonly mountsInSandbox: Env;
  };
  readonly maskEntries: Readonly<Record<string, number | string>>;
  readonly rootWrite: string;
  readonly mounts: readonly SeenMount[];
  readonly env: Readonly<Record<string, boolean>>;
  readonly dns: Readonly<Record<"system" | "embedded" | "observer" | "public", unknown>>;
  readonly egress: Env;
  readonly pidsMax: string;
  readonly memoryMax: string;
  readonly cpuMax: string;
}

const validateProfile = new Ajv2020({ allErrors: true, strict: true, ownProperties: true }).compile<Profile>(
  JSON.parse(readFileSync(join(imagesDir, "sandbox-base", "profile.schema.json"), "utf8")),
);
const readProfile = (): Profile => {
  const value: unknown = JSON.parse(readFileSync(join(imagesDir, "sandbox-base", "profile.json"), "utf8"));
  if (!validateProfile(value)) {
    throw new Error(`invalid sandbox profile: ${JSON.stringify(validateProfile.errors)}`);
  }
  return value;
};
const profile = readProfile();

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
/** The tree whose masked and read-only paths the image runs without, if any. */
const unmaskedTree = (image: ImageName): string | undefined =>
  exceptionsOf(image).flatMap((e) => ("unmaskPaths" in e ? [e.unmaskPaths] : []))[0];
const under = (tree: string | undefined, path: string): boolean =>
  tree !== undefined && (path === tree || path.startsWith(`${tree}/`));
/** The image's own AppArmor profile, if it has one; otherwise the daemon's default applies. */
const appArmorProfile = (image: ImageName): string | undefined =>
  exceptionsOf(image).flatMap((e) => ("appArmor" in e ? [e.appArmor] : []))[0];

/** What the runtime masks or remounts read-only for this image. */
const runtimeMasks = (
  image: ImageName,
): { readonly masked: readonly string[]; readonly readOnly: readonly string[] } => {
  const tree = unmaskedTree(image);
  return {
    masked: profile.runtimeMounts.masked.filter((path) => !under(tree, path)),
    readOnly: profile.runtimeMounts.readOnly.filter((path) => !under(tree, path)),
  };
};

const seccompFiles = new Map<ImageName, string>();
/** The image's seccomp policy: the profile's file, its narrowed rules replaced, its allow rules appended. */
const seccompFile = (image: ImageName): string => {
  const base = join(imagesDir, "sandbox-base", profile.seccomp);
  const rules = exceptionsOf(image).flatMap((e) => ("seccompAllow" in e ? [e.seccompAllow] : []));
  const narrowings = exceptionsOf(image).flatMap((e) => ("seccompNarrow" in e ? [e.seccompNarrow] : []));
  if (rules.length === 0 && narrowings.length === 0) return base;
  const known = seccompFiles.get(image);
  if (known !== undefined) return known;
  const policy: { readonly syscalls: (SeccompRule & Readonly<Record<string, unknown>>)[] } = JSON.parse(
    readFileSync(base, "utf8"),
  );
  for (const { names, from, to } of narrowings) {
    const matches = policy.syscalls.flatMap((rule, i) =>
      isDeepStrictEqual([rule.names, rule.args], [names, from]) ? [i] : [],
    );
    const [index] = matches;
    const rule = index === undefined ? undefined : policy.syscalls[index];
    if (matches.length !== 1 || index === undefined || rule === undefined) {
      throw new Error(`${image}: ${matches.length} base seccomp rules match the one to narrow (${names.join(", ")})`);
    }
    policy.syscalls[index] = { ...rule, args: to };
  }
  policy.syscalls.push(...rules.map((rule) => ({ ...rule, action: "SCMP_ACT_ALLOW" })));
  const file = join(root, `seccomp-${image}.json`);
  writeFileSync(file, JSON.stringify(policy));
  seccompFiles.set(image, file);
  return file;
};

const CA_TARGET = "/etc/factory/ca/bundle.pem";
const useCaBundle = (mode: Mode, values: Env): boolean => mode === "proxy_injected" || values.caBundle !== undefined;
const runMounts = (mode: Mode, values: Env): readonly Mount[] =>
  profile.mounts.filter((mount) => mount.target !== CA_TARGET || useCaBundle(mode, values));

/** The run's environment: exactly the profile's allowlist, never the parent's. */
const runEnv = (image: ImageName, mode: Mode, values: Env): Env => ({
  ...Object.fromEntries(
    Object.entries(profile.environment.run)
      .filter(([, value]) => value !== CA_TARGET || useCaBundle(mode, values))
      .map(([name, value]) => [name, fill(value, values)]),
  ),
  ...Object.fromEntries(
    profile.environment.credentials[mode][image].map((name) => [
      name,
      mode === "token_in_sandbox_exception" ? fill(`{${name}}`, values) : `PLACEHOLDER-${name}`,
    ]),
  ),
});

const expectedEnv = (image: ImageName, mode: Mode, values: Env): Env => ({
  ...profile.environment.image["sandbox-base"],
  ...profile.environment.image[image],
  ...runEnv(image, mode, values),
  ...profile.environment.runtime,
});

const PROBE_COMMAND = ["node", "--input-type=module", "-"] as const;
// Use the runner's non-provider hook for fixed probes and controls in the two provider images.
const REWRITE_ONLY = "/usr/local/bin/sandbox-rewrite";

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
  // Only an image with its own AppArmor profile names one; the others keep the daemon's default.
  ...(appArmorProfile(exceptionsFrom) === undefined
    ? []
    : ["--security-opt", `apparmor=${appArmorProfile(exceptionsFrom)}`]),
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
  ...(extra.includes("--entrypoint") ? [] : ["--entrypoint", profile.entrypoint]),
  ...runMounts(mode, values).flatMap((m) => [
    "--mount",
    `type=bind,source=${fill(m.source, values)},target=${m.target}${m.readOnly ? ",readonly" : ""}`,
  ]),
  ...Object.entries(runEnv(image, mode, values)).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
  ...extra,
  `${image}:local`,
  ...command,
];

/** The Docker Engine API on the daemon's unix socket (curl, so the test stays synchronous). */
const engine = (method: string, path: string, body: unknown): string => {
  const host = docker(["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"]).trim();
  if (!host.startsWith("unix://")) throw new Error(`the Engine API is reached over a unix socket only, not ${host}`);
  const run = spawnSync(
    "curl",
    ["-sS", "--fail-with-body", "--unix-socket", host.slice("unix://".length), "-X", method].concat([
      "-H",
      "content-type: application/json",
      "--data-binary",
      "@-",
      `http://localhost${path}`,
    ]),
    { encoding: "utf8", input: JSON.stringify(body), timeout: 60_000 },
  );
  assert.equal(run.status, 0, `Engine API ${method} ${path} failed: ${run.stdout}${run.stderr}`);
  return run.stdout;
};

interface Inspected {
  /** The ID of the image it was created from. */
  readonly Image: string;
  readonly Config: Readonly<Record<string, unknown>>;
  readonly HostConfig: Readonly<Record<string, unknown>> & {
    readonly MaskedPaths: readonly string[];
    readonly ReadonlyPaths: readonly string[];
  };
  readonly NetworkSettings: { readonly Networks: Readonly<Record<string, unknown>> };
}

/**
 * Runs a sandbox the way the runtime does. Most images: `docker run`. An image whose masked
 * paths under one tree go (unmaskPaths): the docker CLI creates the container (every other
 * option exactly as `docker run`, and the daemon's default masks), then the Engine API creates
 * it again with only the masked and read-only paths under that tree left out, since the CLI can
 * drop them only all together.
 */
const sandboxRun = (
  image: ImageName,
  mode: Mode,
  values: Env,
  command: readonly string[] = PROBE_COMMAND,
  extra: readonly string[] = [],
  exceptionsFrom: ImageName = image,
  input?: string,
) => {
  const args = runArgs(image, mode, values, command, extra, exceptionsFrom);
  const tree = unmaskedTree(exceptionsFrom);
  if (tree === undefined) return dockerRun(args, input);
  const [run, rm, interactive, ...rest] = args;
  assert.deepEqual([run, rm, interactive], ["run", "--rm", "-i"]);
  const draft =
    docker(["create", "-i", ...rest])
      .trim()
      .split("\n")
      .pop() ?? "";
  const [info]: readonly Inspected[] = JSON.parse(docker(["inspect", draft]));
  docker(["rm", draft]);
  assert.ok(info !== undefined, "docker inspect returned nothing");
  const { Id: id }: { readonly Id: string } = JSON.parse(
    engine("POST", "/containers/create", {
      ...info.Config,
      Image: info.Image, // not its tag, which may name another image by now
      HostConfig: {
        ...info.HostConfig,
        MaskedPaths: info.HostConfig.MaskedPaths.filter((path) => !under(tree, path)),
        ReadonlyPaths: info.HostConfig.ReadonlyPaths.filter((path) => !under(tree, path)),
      },
      NetworkingConfig: {
        EndpointsConfig: Object.fromEntries(Object.keys(info.NetworkSettings.Networks).map((n) => [n, {}])),
      },
    }),
  );
  try {
    return dockerRun(["start", "--attach", "--interactive", id], input);
  } finally {
    dockerRun(["rm", "--force", id]);
  }
};

/** Docker's memory size ("4g") in bytes. */
const bytes = (size: string): number => {
  const match = /^(\d+)([kmg])$/.exec(size);
  if (match === null) throw new Error(`unsupported memory size in profile: ${size}`);
  return Number(match[1]) * 1024 ** ("kmg".indexOf(match[2] ?? "") + 1);
};

const runId = randomUUID().slice(0, 8);
const root = mkdtempSync(join(tmpdir(), "sandbox-test-"));
const probeSource = readFileSync(join(imagesDir, "test", "probe.mjs"), "utf8");
const AGY_HELPERS = ["agy-sandbox.pl", "GuardFault.pm", "fake-model.mjs"] as const;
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

let containersReady = false;
let containersStarted = false;
const prepareContainers = () => {
  if (containersReady) return;
  assert.ok(!containersStarted, "the container setup failed");
  containersStarted = true;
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
  containersReady = true;
};

after(() => {
  if (containersStarted) {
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
    dockerRun(["network", "rm", network, controlNetwork]);
  }
  rmSync(root, { recursive: true, force: true });
  rmSync(clientConfig, { recursive: true, force: true });
});

// Why: a typo in a nested security policy must fail even when the required fields are present.
test("the profile schema rejects an unknown network option", () => {
  const malformed = {
    ...profile,
    network: { ...profile.network, create: { ...profile.network.create, interal: true } },
  };
  assert.equal(validateProfile(malformed), false);
  assert.ok(
    validateProfile.errors?.some(
      (error) => error.instancePath === "/network/create" && error.keyword === "additionalProperties",
    ),
  );
});

// Why: silently filling a missing security setting could make a sandbox run with weaker defaults.
test("the profile schema requires the privilege setting", () => {
  const { noNewPrivileges: _missing, ...malformed } = profile;
  assert.equal(validateProfile(malformed), false);
  assert.ok(
    validateProfile.errors?.some(
      (error) => error.keyword === "required" && error.message === "must have required property 'noNewPrivileges'",
    ),
  );
});

// Why: a profile change must never give the native Claude credential to another image.
test("the profile schema permits the native token only for Claude", () => {
  const token = ["CLAUDE_CODE_OAUTH_TOKEN"];
  const native = { "sandbox-base": [], "sandbox-agy": [], "sandbox-claude": token, "sandbox-codex": [] };
  assert.deepEqual(profile.environment.credentials.token_in_sandbox_exception, native);
  const malformed = {
    ...profile,
    environment: {
      ...profile.environment,
      credentials: {
        ...profile.environment.credentials,
        token_in_sandbox_exception: { ...native, "sandbox-codex": token },
      },
    },
  };
  assert.equal(validateProfile(malformed), false);
});

// Why: provisioning must never be directed outside the assignment home or to another provider's files.
test("the profile schema pins native login targets inside the harness home", () => {
  const targets = {
    "sandbox-codex": { file: ".codex/auth.json" },
    "sandbox-agy": { directories: [".gemini/antigravity-cli", ".config/antigravity"] },
  };
  assert.deepEqual(profile.nativeLoginTargets, targets);
  const { nativeLoginTargets: _missing, ...rest } = profile;
  assert.equal(validateProfile(rest), false);
  for (const change of [
    { "sandbox-codex": { file: "../auth.json" } },
    { "sandbox-agy": { directories: ["/workspace"] } },
    { "sandbox-claude": targets["sandbox-codex"] },
  ]) {
    assert.equal(validateProfile({ ...rest, nativeLoginTargets: { ...targets, ...change } }), false);
  }
});

// Why: a session started directly on a vendor binary would skip the mandatory web controls.
test("the profile schema requires the image wrappers for provider launches", () => {
  const { providerLaunch, ...rest } = profile;
  assert.deepEqual(providerLaunch, {
    "sandbox-claude": "/usr/local/bin/claude",
    "sandbox-codex": "/usr/local/bin/codex",
  });
  assert.equal(validateProfile(rest), false);
  for (const image of Object.keys(providerLaunch)) {
    assert.equal(validateProfile({ ...rest, providerLaunch: { ...providerLaunch, [image]: "/opt/vendor" } }), false);
  }
});

// Why: the native modes can use the image trust store, while proxy injection needs its own CA.
test("the CA mount and variables follow bundle availability and auth mode", () => {
  const values = {
    runId,
    runsRoot: root,
    harnessHomeRoot: root,
    provider: "sandbox-base",
    assignmentId: "a",
    runToken: "fixture-run-token",
    proxyIp: "192.0.2.10",
    gatewayUrl: "http://192.0.2.10/",
  };
  const caBundle = "/fixture-ca.pem";
  const caTarget = "/etc/factory/ca/bundle.pem";
  for (const mode of MODES.filter((mode) => mode !== "proxy_injected")) {
    assert.ok(!runArgs("sandbox-base", mode, values).some((arg) => arg.includes(caTarget)), mode);
    assert.equal(
      runArgs("sandbox-base", mode, { ...values, caBundle }).filter((arg) => arg.includes(caTarget)).length,
      4,
      mode,
    );
  }
  assert.throws(() => runArgs("sandbox-base", "proxy_injected", values), /caBundle/);
  assert.equal(
    runArgs("sandbox-base", "proxy_injected", { ...values, caBundle }).filter((arg) => arg.includes(caTarget)).length,
    4,
  );
});

// Why: the probe must report mismatches and unexpected keys without writing their values.
test("the probe reports environment matches without leaking values", () => {
  const env = {
    CLAUDE_CODE_OAUTH_TOKEN: "fixture-claude-token",
    HTTPS_PROXY: "http://fixture-proxy-token@192.0.2.10:8080",
    UNEXPECTED: "fixture-unexpected-secret",
  };
  const expected = { CLAUDE_CODE_OAUTH_TOKEN: env.CLAUDE_CODE_OAUTH_TOKEN, HTTPS_PROXY: "wrong-proxy" };
  const run = spawnSync(process.execPath, [...PROBE_COMMAND.slice(1), "--environment-only"], {
    encoding: "utf8",
    env,
    input: `const EXPECTED_ENV = ${JSON.stringify(expected)};\n${probeSource}`,
  });
  assert.equal(run.status, 0, run.stderr);
  assert.ok(Object.values(env).every((value) => !run.stdout.includes(value) && !run.stderr.includes(value)));
  const report: Readonly<Record<string, unknown>> = JSON.parse(run.stdout);
  assert.equal(report.CLAUDE_CODE_OAUTH_TOKEN, true);
  assert.equal(report.HTTPS_PROXY, false);
  assert.equal(report.UNEXPECTED, false);
});

// Why: every loosening of the profile weakens the boundary for everything in that container, so each
// one is reviewed. Only sandbox-agy has exceptions (an owner decision: agy's own terminal sandbox
// is its credential boundary and must start, ADR-0015 v2), and only these: the two clones agy's sandbox
// makes (its startup check, and a command, which also gets a network namespace), mount with only the flag sets it uses, the four calls that finish its root, AppArmor that
// allows only its mounts, and /proc without masks (the kernel refuses agy's new proc otherwise; /sys keeps its masks). Any
// other image, syscall, argument or path fails here until it is reviewed.
test("the profile's per-image exceptions are exactly the reviewed ones", () => {
  const CLONE_NAMESPACE_FLAGS = 0x7e020000;
  const CLONE_UNTRACED = 0x800000;
  const AGY_SANDBOX_NAMESPACES = 0x34020000; // CLONE_NEWNS | CLONE_NEWUTS | CLONE_NEWUSER | CLONE_NEWPID
  const CLONE_NEWNET = 0x40000000;
  const mountWithFlags = (flags: number) => ({
    seccompAllow: { names: ["mount"], args: [{ index: 3, value: flags, op: "SCMP_CMP_EQ" }] },
  });
  const reviewed: Readonly<Record<string, readonly unknown[]>> = {
    "sandbox-agy": [
      {
        seccompAllow: {
          names: ["clone"],
          args: [
            {
              index: 0,
              value: CLONE_NAMESPACE_FLAGS + CLONE_UNTRACED,
              valueTwo: AGY_SANDBOX_NAMESPACES,
              op: "SCMP_CMP_MASKED_EQ",
            },
          ],
        },
      },
      {
        seccompAllow: {
          names: ["clone"],
          args: [
            {
              index: 0,
              value: CLONE_NAMESPACE_FLAGS + CLONE_UNTRACED,
              valueTwo: AGY_SANDBOX_NAMESPACES + CLONE_NEWNET,
              op: "SCMP_CMP_MASKED_EQ",
            },
          ],
        },
      },
      {
        seccompNarrow: {
          names: ["clone"],
          from: [{ index: 0, value: CLONE_NAMESPACE_FLAGS, op: "SCMP_CMP_MASKED_EQ" }],
          to: [{ index: 0, value: CLONE_NAMESPACE_FLAGS + CLONE_UNTRACED, op: "SCMP_CMP_MASKED_EQ" }],
        },
      },
      mountWithFlags(0x44000), // MS_REC | MS_PRIVATE
      mountWithFlags(0), // the two tmpfs mounts
      mountWithFlags(0xe), // MS_NOSUID | MS_NODEV | MS_NOEXEC, the new proc
      mountWithFlags(0x45000), // MS_BIND | MS_REC | MS_PRIVATE, each host path a command may see
      mountWithFlags(6), // MS_NOSUID | MS_NODEV, a fresh /dev/shm and /tmp
      mountWithFlags(0x1021), // MS_BIND | MS_REMOUNT | MS_RDONLY, the new root
      {
        seccompAllow: {
          names: ["mount_setattr"],
          args: [
            { index: 0, value: 0xffffffff, valueTwo: 0xffffff9c, op: "SCMP_CMP_MASKED_EQ" }, // AT_FDCWD
            { index: 2, value: 0x8100, op: "SCMP_CMP_EQ" }, // AT_SYMLINK_NOFOLLOW | AT_RECURSIVE
            { index: 4, value: 32, op: "SCMP_CMP_EQ" }, // the structure's size
          ],
        },
      },
      { seccompAllow: { names: ["pivot_root"] } },
      { seccompAllow: { names: ["sethostname"], args: [{ index: 1, value: 7, op: "SCMP_CMP_EQ" }] } }, // "sandbox"
      { seccompAllow: { names: ["umount2"], args: [{ index: 1, value: 2, op: "SCMP_CMP_EQ" }] } }, // MNT_DETACH
      { appArmor: "sandbox-agy" },
      { unmaskPaths: "/proc" },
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

// Why: the exceptions are per image; every other image must run exactly the profile it ran before
// them. Its seccomp policy is the profile's file itself, unmodified, it names no AppArmor profile
// (the daemon's default applies) and runs with the daemon's default masks (a plain `docker run`).
test("every image without exceptions runs the base profile unchanged", () => {
  const base = join(imagesDir, "sandbox-base", profile.seccomp);
  const agyPolicy: { readonly syscalls: readonly unknown[] } = JSON.parse(
    readFileSync(seccompFile("sandbox-agy"), "utf8"),
  );
  const basePolicy: { readonly syscalls: readonly unknown[] } = JSON.parse(readFileSync(base, "utf8"));
  // sandbox-agy's policy is the base's rules in order, one of them (the plain clone) narrowed, then
  // its allow rules.
  const changed = basePolicy.syscalls.flatMap((rule, i) =>
    isDeepStrictEqual(rule, agyPolicy.syscalls[i]) ? [] : [[rule, agyPolicy.syscalls[i]]],
  );
  const plainClone = (mask: number) => ({
    names: ["clone"],
    action: "SCMP_ACT_ALLOW",
    args: [{ index: 0, value: mask, op: "SCMP_CMP_MASKED_EQ" }],
    excludes: { caps: ["CAP_SYS_ADMIN"], arches: ["s390", "s390x"] },
  });
  assert.deepEqual(changed, [[plainClone(0x7e020000), plainClone(0x7e820000)]]);
  assert.equal(agyPolicy.syscalls.length, basePolicy.syscalls.length + 12);
  for (const image of IMAGES.filter((name) => exceptionsOf(name).length === 0)) {
    const args = runArgs(image, "native_isolated", {
      runId,
      runsRoot: root,
      harnessHomeRoot: root,
      provider: image,
      assignmentId: "a",
      caBundle: "/x",
      runToken: "t",
      proxyIp: "192.0.2.10",
      gatewayUrl: "http://192.0.2.10/",
    });
    assert.equal(seccompFile(image), base, `${image}: its seccomp policy is not the profile's file`);
    const securityOptions = args.flatMap((arg, i) => (args[i - 1] === "--security-opt" ? [arg] : []));
    assert.deepEqual(securityOptions, ["no-new-privileges", `seccomp=${base}`], `${image}: security options`);
    assert.equal(unmaskedTree(image), undefined);
  }
});

/** The /sys paths seen masked in sandbox-base (which runs first): what the host's daemon masks. */
let baseSysMasks: readonly string[] | undefined;

for (const image of IMAGES) {
  describe(image, () => {
    before(prepareContainers);
    for (const mode of MODES) {
      const assignmentId = `${image}-${mode}`;
      const values: Env = {
        runId,
        runsRoot: root,
        harnessHomeRoot: join(root, "homes"),
        provider: image,
        assignmentId,
        ...(mode === "proxy_injected" ? { caBundle: join(root, "bundle.pem") } : {}),
        ...(mode === "token_in_sandbox_exception" && image === "sandbox-claude"
          ? { CLAUDE_CODE_OAUTH_TOKEN: "fixture-native-claude-token" }
          : {}),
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
        if (values.caBundle !== undefined) writeFileSync(values.caBundle, "test bundle, not a certificate\n");
        // An agent's earlier edit to each rewritten config file, which must not survive a start.
        // native_isolated runs plant an edited file; the other runs plant the file's top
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
        const expected = expectedEnv(image, mode, values);
        const probe = `const TARGETS = ${JSON.stringify(targets)};\nconst EXPECTED_ENV = ${JSON.stringify(expected)};\n${probeSource}`;
        const extra = ["--dns", targets.dnsObserver];
        if (image in profile.providerLaunch) extra.push("--entrypoint", REWRITE_ONLY);
        const run = sandboxRun(image, mode, values, PROBE_COMMAND, extra, image, probe);
        assert.equal(run.status, 0, `the probe failed: ${run.stderr}`);
        const report: ProbeReport = JSON.parse(run.stdout);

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
        // On a host with AppArmor each image runs under its profile, the daemon's default unless
        // it has its own (an unreadable label: no AppArmor).
        const appArmorEnforced = !report.appArmor.startsWith("unreadable");
        if (appArmorEnforced) {
          assert.equal(report.appArmor, `${appArmorProfile(image) ?? "docker-default"} (enforce)`);
        }
        // No image may create a namespace, except sandbox-agy with exactly the clones its own
        // sandbox makes: user, mount, PID and UTS namespaces together, alone or with a network
        // namespace, no subset of them and no other namespace with them; no unshare, and no clone3, whose flags seccomp cannot see
        // (ENOSYS, 38, so callers fall back to clone). No image may mount in the container's own
        // namespaces, sandbox-agy included.
        const agy = image === "sandbox-agy";
        const AGY_SET = "NEWNS|NEWUTS|NEWUSER|NEWPID";
        const { clones, untraced, setupHere, mountsInSandbox, ...syscalls } = report.namespaces;
        assert.equal(
          Object.keys(clones).length,
          21,
          "15 subsets of agy's set, 3 supersets, 3 more with a network namespace",
        );
        assert.deepEqual(
          clones,
          Object.fromEntries(
            Object.keys(clones).map((set) => [
              set,
              agy && [AGY_SET, `${AGY_SET}|NEWNET`].includes(set) ? "ok" : "-1 1",
            ]),
          ),
        );
        // The guard in sandbox-agy traces every process; the others trace nothing and keep the base rule.
        assert.deepEqual(untraced, { plain: agy ? "-1 1" : "ok", agySet: "-1 1", agyCommandSet: "-1 1" });
        // sandbox-agy's mount over /tmp passes seccomp (flags 0) and is refused by its AppArmor
        // profile where that is enforced (EACCES), else by the kernel (EPERM, no capability).
        assert.deepEqual(syscalls, {
          unshareUser: "-1 1",
          clone3: "-1 38",
          mountHere: agy && appArmorEnforced ? "-1 13" : "-1 1",
        });
        // What finishes agy's new root does nothing in the container's own namespaces, in any image.
        assert.deepEqual(setupHere, {
          mountSetattr: "-1 1",
          pivotRoot: "-1 1",
          umount: "-1 1",
          sethostname: "-1 1",
          setns: "-1 1",
        });
        // Inside agy's namespaces sandbox-agy may make agy's mounts. Any other flag set
        // is refused by seccomp (EPERM); agy's flag sets with another filesystem type or target are
        // refused by AppArmor (EACCES) on a host with AppArmor, and left to the kernel elsewhere.
        if (agy) {
          const AGY_MOUNTS = ["private", "shm", "sandboxRoot", "proc"];
          const OTHER_FLAGS = [
            "bind",
            "rbind",
            "move",
            "remountReadOnly",
            "remountBindWritable",
            "readOnlyTmpfs",
            "shared",
          ];
          const OTHER_ARGS = ["setattrNotRecursive", "setattrLarger", "hostname", "umountNotDetached"];
          const OTHER_TARGETS = [
            "procElsewhere",
            "tmpfsElsewhere",
            "devpts",
            "privateElsewhere",
            "bindElsewhere",
            "umountElsewhere",
            "pivotElsewhere",
          ];
          assert.deepEqual(
            Object.keys(mountsInSandbox).sort(),
            [...AGY_MOUNTS, ...OTHER_FLAGS, ...OTHER_ARGS, ...OTHER_TARGETS].sort(),
          );
          for (const name of AGY_MOUNTS) assert.equal(mountsInSandbox[name], "ok", `agy's ${name} mount`);
          for (const name of [...OTHER_FLAGS, ...OTHER_ARGS]) {
            assert.equal(mountsInSandbox[name], "-1 1", `${name} was not refused`);
          }
          if (appArmorEnforced) {
            for (const name of OTHER_TARGETS) assert.equal(mountsInSandbox[name], "-1 13", `${name} was not refused`);
          }
        } else {
          assert.deepEqual(mountsInSandbox, { clone: "-1 1" });
        }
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

        assert.deepEqual(Object.keys(report.env).sort(), Object.keys(expected).sort());
        for (const name of Object.keys(expected)) assert.equal(report.env[name], true, name);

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
        // The masks that did not appear: every image has the /sys masks sandbox-base has.
        const sysMasks = report.mounts
          .filter((m) => m.mountPoint.startsWith("/sys/") && kernel[m.mountPoint] === undefined)
          .map((m) => m.mountPoint)
          .sort();
        baseSysMasks ??= image === "sandbox-base" ? sysMasks : undefined;
        assert.ok(baseSysMasks !== undefined && baseSysMasks.length > 0, "no /sys mask was seen in sandbox-base");
        assert.deepEqual(sysMasks, baseSysMasks, "a /sys mask is missing");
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
          ...runMounts(mode, values).map((m) => m.target),
          ...profile.tmpfs.map((t) => t.target),
          ...profile.runtimeMounts.targets,
        ].sort();
        assert.deepEqual(visible, rule);
        for (const mount of runMounts(mode, values)) {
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

for (const { image, cli, fixed, starts, overrides } of [
  {
    image: "sandbox-claude",
    cli: "claude",
    fixed: ["--disallowedTools", "WebSearch", "WebFetch", "--setting-sources", ""],
    starts: [
      ["-p", "hello world"],
      ["-p", "--resume", randomUUID()],
      ["-p", "--", "--disallowedTools=x"],
      ["-p", "-nproject", "--system-prompt", "--setting-sources=user", "--model=sonnet", "hello"],
      ["-prsession", "--max-turns", "2", "--append-system-prompt=--disallowed-tools=x", "-"],
    ],
    overrides: [
      ["--disallowedTools", "Other"],
      ["--disallowed-tools=Other"],
      ["--setting-sources=user"],
      ["-p", "--resume", "--disallowedTools=Other"],
      // Claude consumes even "--" as a required value, so the following option is still active.
      ["--system-prompt", "--", "--disallowedTools=Other"],
      ["--allowedTools", "Read", "Write", "--setting-sources", "user"],
      ["--model=sonnet", "--disallowedTools=Other"],
    ],
  },
  {
    image: "sandbox-codex",
    cli: "codex",
    fixed: ["-c", 'web_search="disabled"'],
    starts: [
      ["exec", "-s", "read-only", "--json", "hello world"],
      ["exec", "resume", randomUUID()],
      ["exec", "--experimental-json", "--", "--search"],
      ["exec", "-s", "read-only", "--", "- check the patch"],
      ["-aon-request", "exec", "-C/workspace", "-sworkspace-write", "-o/tmp/out", "-mgpt-5-codex", "-ipic.png", "hi"],
      ["-a", "never", "exec", "-C", "/workspace", "-o", "/tmp/out", "-m", "gpt-5-codex", "-i", "pic.png", "-"],
      ["exec", "--model=gpt-5-codex", "--output-last-message", "/tmp/out", "--json", "check -c and --search"],
    ],
    overrides: [
      ["--search"],
      ["-c", "web_search=live"],
      ["-cweb_search=live"],
      ["-hcweb_search=live"],
      ["exec", "-C/workspace", "-pother"],
      ["exec", "--json", "--config=web_search=live"],
      ["--model=gpt-5-codex", "--search"],
      ["--config=web_search=cached"],
      ["exec", "resume", "--config", "web_search=live"],
      ["--enable", "web_search_request"],
      ["--profile", "untrusted"],
      ["-puntrusted"],
    ],
  },
] as const) {
  // Why: a later flag could replace the wrapper's choice, including after a subcommand.
  test(`the ${cli} wrapper refuses overrides before exec`, () => {
    const wrapper = join(imagesDir, image, cli);
    for (const args of overrides) {
      const run = spawnSync("sh", [wrapper, ...args], { encoding: "utf8", env: {} });
      assert.equal(run.status, 2, args.join(" "));
      assert.match(run.stderr, /fixed by the image/);
    }
  });

  // Why: a new option may change how subsequent arguments are parsed.
  test(`the ${cli} wrapper refuses unknown options before exec`, () => {
    for (const option of ["--unknown-option=value", "-z", "-qcweb_search=live"]) {
      const run = spawnSync("sh", [join(imagesDir, image, cli), option], { encoding: "utf8", env: {} });
      assert.equal(run.status, 2, option);
      assert.match(run.stderr, /unknown option/);
      assert.ok(!run.stderr.includes("=value"));
    }
  });

  const prepareLaunch = (assignmentId: string) => {
    prepareContainers();
    const values = {
      runId,
      runsRoot: root,
      harnessHomeRoot: join(root, "homes"),
      provider: image,
      assignmentId,
      runToken: "run-token-placeholder",
      proxyIp: "192.0.2.10",
      gatewayUrl: "http://192.0.2.10:8443/mcp",
    };
    dir(join(root, "runs", runId, "workspace"));
    const home = dir(join(values.harnessHomeRoot, image, assignmentId));
    return { home, values };
  };

  if (cli === "codex") {
    // Why: a recorder cannot tell us whether the pinned CLI accepts the injected config.
    test("sandbox-codex: the real CLI reports its version and exec help through sandbox-entry", () => {
      const { values } = prepareLaunch("codex-real");
      const launch = (...args: string[]) =>
        docker(runArgs(image, "native_isolated", values, [profile.providerLaunch[image], ...args]));
      const pin: { dependencies: { "@openai/codex": string } } = JSON.parse(
        readFileSync(join(imagesDir, image, "package.json"), "utf8"),
      );
      assert.equal(launch("--version").trim(), `codex-cli ${pin.dependencies["@openai/codex"]}`);
      assert.match(launch("exec", "--help"), /Usage: codex exec/);
    });
  }

  // Why: observe the native executable's inputs. A shell recorder would add PWD itself.
  test(`${image}: fresh and resumed starts always disable web tools and preserve the exact environment`, () => {
    const { home, values } = prepareLaunch(`${image}-launch`);
    const expected = expectedEnv(image, "native_isolated", values);
    const bin = dir(join(root, `${cli}-recorder`));
    writeFileSync(
      join(bin, cli),
      `#!/usr/local/bin/node
const expected = ${JSON.stringify(expected)};
const env = Object.fromEntries(Object.entries(process.env).map(([key, value]) =>
  [key, expected[key] === "*" || expected[key] === value]));
console.log(JSON.stringify({ argv: process.argv.slice(2), env }));
`,
      { mode: 0o755 },
    );
    // Intercept the binary itself so an npm launcher adding variables is visible too.
    const vendorBin =
      cli === "claude"
        ? "/opt/claude-code/node_modules/.bin"
        : docker(
            runArgs(
              image,
              "native_isolated",
              values,
              ["-c", 'printf "%s" /opt/codex/node_modules/@openai/codex-linux-*/vendor/*/bin'],
              ["--entrypoint", "/bin/sh"],
            ),
          );
    const bind = ["--mount", `type=bind,source=${bin},target=${vendorBin},readonly`];
    const config = profile.configRewrite.files[image][0];
    assert.ok(config);
    dir(dirname(join(home, config)));
    for (const args of starts) {
      writeFileSync(join(home, config), "mutated by the agent\n");
      const output = docker(runArgs(image, "native_isolated", values, [profile.providerLaunch[image], ...args], bind));
      const report: { argv: string[]; env: Record<string, boolean> } = JSON.parse(output);
      assert.deepEqual(report.argv, [...fixed, ...args]);
      assert.deepEqual(report.env, Object.fromEntries(Object.keys(expected).map((key) => [key, true])));
      assert.deepEqual(readFileSync(join(home, config)), readFileSync(join(imagesDir, image, "harness", config)));
      rmSync(join(home, config));
    }
    for (const command of [[`${vendorBin}/${cli}`], ["sh", "-c", "exit 0"], ["node", "-e", "process.exit(0)"]]) {
      const bypass = dockerRun(runArgs(image, "native_isolated", values, command, bind));
      assert.equal(bypass.status, 2);
      assert.match(bypass.stderr, /expected .* launcher/);
    }
    const conflict = dockerRun(runArgs(image, "native_isolated", values, [cli, ...overrides[0]], bind));
    assert.equal(conflict.status, 2);
    assert.match(conflict.stderr, /fixed by the image/);
  });
}

// Why: an agent must not change its CLI's config. A resumed claude must not run code the agent planted for it in
// any settings source it can write: MCP servers in ~/.claude.json (user and project scope)
// or the workspace's .mcp.json, and hooks or an apiKeyHelper in the user, project and
// local settings files. Each runs outside the tool permissions. `claude mcp list` starts
// every MCP server it loads; `claude -p` fires SessionStart and UserPromptSubmit hooks
// and, with no credential, asks the apiKeyHelper for one.
test("sandbox-claude: MCP servers, hooks and helpers an agent planted for a resume never run", () => {
  prepareContainers();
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
        [
          "--entrypoint",
          REWRITE_ONLY,
          "--mount",
          `type=bind,source=${blank},target=/etc/claude-code/managed-settings.json,readonly`,
        ],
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
      runArgs(
        "sandbox-claude",
        "native_isolated",
        values,
        [
          "sh",
          "-c",
          `printf '%s' '${settings("user")}' > "$HOME/.claude/settings.json"; exec timeout 90 claude -p hi --output-format json`,
        ],
        ["--entrypoint", REWRITE_ONLY],
      ),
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

// Why: agy's own terminal sandbox is the credential boundary in sandbox-agy (ADR-0015 v2), and agy
// fails open: when the sandbox cannot start it warns and runs commands unsandboxed. The image's
// wrapper must not start agy unless the kernel allows agy's sandbox setup, must pin what could turn
// the sandbox off (flags, environment, config), and its guard must stop any program about to run
// outside a finished sandbox before it runs. There is no login, so agy itself waits for one and runs
// no command: agy's own sandbox server is started directly to see what a finished sandbox is, and the
// guard is shown on stand-in programs that take the same steps, or leave one out.
describe("sandbox-agy: agy runs only inside its own sandbox", () => {
  before(prepareContainers);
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
  const inSandboxAgy = (script: string, exceptionsFrom: ImageName = "sandbox-agy") => {
    dir(join(root, "runs", runId, "workspace"));
    dir(join(root, "homes", "sandbox-agy", "sandbox-agy-wrapper"));
    writeFileSync(values.caBundle ?? "", "test bundle, not a certificate\n");
    for (const file of AGY_HELPERS) {
      const text = readFileSync(join(imagesDir, "test", file), "utf8");
      writeFileSync(join(root, "runs", runId, "workspace", file), text, { mode: 0o644 });
    }
    return sandboxRun("sandbox-agy", "native_isolated", values, ["sh", "-c", script], [], exceptionsFrom);
  };
  const GUARD = "/usr/local/lib/sandbox-agy/guard";
  // Every antigravity process still alive, by pid.
  const LEFT =
    'left=; for p in /proc/[0-9]*; do [ "$(readlink $p/exe 2>/dev/null)" = /opt/agy/antigravity ] && left="$left $(basename $p)"; done; [ -n "$left" ] || left=" none"; echo "left:$left"';

  test("when the kernel refuses agy's sandbox setup, agy is never started", () => {
    // The strict profile (no exceptions): the clone agy's sandbox needs is refused.
    const run = inSandboxAgy(
      'agy -p hi </dev/null >/dev/null & w=$!; seen=no; while kill -0 $w 2>/dev/null; do for p in /proc/[0-9]*; do [ "$(readlink $p/exe 2>/dev/null)" = /opt/agy/antigravity ] && seen=yes; done; done; wait $w; echo "agy exit $? antigravity started: $seen"',
      "sandbox-base",
    );
    assert.match(run.stdout, /^agy exit 3 antigravity started: no$/m, run.stdout + run.stderr);
    assert.match(
      run.stderr,
      /^sandbox-agy: the kernel refuses agy's sandbox \(clone: Operation not permitted\); agy not started \(fail closed\)$/m,
    );
  });

  test("when it allows it, agy runs traced by the guard, with --sandbox and only the allowlisted environment", () => {
    const run = inSandboxAgy(
      [
        "FOO_OVERRIDE=1 ANTIGRAVITY_SANDBOX=false AGY_CLI_DISABLE_AUTO_UPDATE=false timeout 15 agy -p hi </dev/null >/dev/null & w=$!",
        "sleep 6",
        'for p in /proc/[0-9]*; do [ "$(readlink $p/exe 2>/dev/null)" = /opt/agy/antigravity ] || continue',
        "  echo \"cmdline: $(tr '\\0' ' ' < $p/cmdline)\"",
        "  echo \"env: $(tr '\\0' '\\n' < $p/environ | grep -v '^AGY_CLI_DISABLE_AUTO_UPDATE=true$' | cut -d= -f1 | sort | tr '\\n' ' ')\"",
        '  t=$(sed -n "s/^TracerPid:\\t//p" $p/status); echo "tracer: $(readlink /proc/$t/exe) $(tr \'\\0\' \' \' < /proc/$t/cmdline | cut -d" " -f1-3)"',
        "  break",
        "done",
        'wait $w; echo "agy exit $?"',
        LEFT,
      ].join("\n"),
    );
    assert.match(run.stdout, /^cmdline: \/opt\/agy\/antigravity --sandbox -p hi $/m, run.stdout + run.stderr);
    // AGY_CLI_DISABLE_AUTO_UPDATE is forced to true (filtered out above only with that value).
    const names = [
      "FACTORY_GATEWAY_URL",
      "FACTORY_RUN_TOKEN",
      "HOME",
      "HOSTNAME",
      "HTTPS_PROXY",
      "HTTP_PROXY",
      "LANG",
      "NODE_EXTRA_CA_CERTS",
      "NODE_VERSION",
      "NO_PROXY",
      "PATH",
      "SSL_CERT_FILE",
    ];
    assert.match(run.stdout, new RegExp(`^env: ${names.join(" ")} $`, "m"));
    assert.match(
      run.stdout,
      /^tracer: \/usr\/bin\/perl\S* \/usr\/bin\/perl \/usr\/local\/lib\/sandbox-agy\/guard \/opt\/agy\/antigravity$/m,
    );
    assert.ok(!run.stderr.includes("sandbox-agy:"), `the wrapper refused or stopped agy: ${run.stderr}`);
    assert.match(run.stdout, /^agy exit 124$/m, "agy did not run until the timeout (it waits for a login)");
    assert.match(run.stdout, /^left: none$/m, "an antigravity process outlived its guard");
  });

  // agy's own startup check, read from its log (trusted here: no agent runs), must agree with the
  // wrapper's pre-flight. Under the strict profile the binary runs alone (the wrapper would refuse);
  // under its own, through the wrapper and the guard, as it runs for an agent.
  test("agy's own sandbox check agrees: unavailable under the strict profile, passed when wrapped under its own", () => {
    const report =
      'echo "enabling=$(cat $log | grep -c "enabling terminal sandbox") unavailable=$(cat $log | grep -c "Terminal sandbox unavailable")"';
    const strict = inSandboxAgy(
      `log=/tmp/agy.log; timeout 10 /opt/agy/antigravity --sandbox -p hi --log-file $log </dev/null >/dev/null 2>&1; ${report}`,
      "sandbox-base",
    );
    assert.match(strict.stdout, /^enabling=1 unavailable=1$/m, strict.stdout + strict.stderr);
    const own = inSandboxAgy(
      `rm -rf $HOME/.gemini/antigravity-cli/log; timeout 10 agy -p hi </dev/null >/dev/null; echo "agy exit $?"; log="$HOME/.gemini/antigravity-cli/log/*"; ${report}`,
    );
    assert.match(own.stdout, /^agy exit 124$/m, own.stdout + own.stderr);
    assert.match(own.stdout, /^enabling=1 unavailable=0$/m, own.stdout + own.stderr);
  });

  // agy's own sandbox server, set up for a command under the image's profile: it finishes (the
  // startup check above stops far earlier), and it ends in the state the guard requires. A new agy
  // that needs more, or ends elsewhere, fails here and not at an agent's first command.
  test("agy's own sandbox finishes its setup for a command, in the state the guard requires", () => {
    const run = inSandboxAgy("perl /workspace/agy-sandbox.pl real");
    // Every line, repeats included: an old root still mounted is a second `root` line.
    const facts = (name: string) =>
      run.stdout
        .split("\n")
        .filter((line) => line.startsWith(`${name} `))
        .map((line) => line.slice(name.length + 1));
    const state = (own: string, filters: number, root: string) => [
      ...["user", "mnt", "pid", "uts", "net"].map((ns) => `own ${ns} namespace: ${own}`),
      ...["CapInh", "CapPrm", "CapEff", "CapBnd", "CapAmb"].map((set) => `${set}: 0000000000000000`),
      `Seccomp_filters: ${filters}`,
      `root: ${root}`,
    ];
    const filters = Number(/^container Seccomp_filters: (\d+)$/m.exec(run.stdout)?.[1]);
    assert.deepEqual(facts("container"), state("no", filters, "overlay ro"), run.stdout + run.stderr);
    assert.deepEqual(facts("sandbox"), state("yes", filters + 1, "tmpfs ro"), run.stdout + run.stderr);
  });

  // agy's own turns under the guard, with a fake model that asks for one command (fake-model.mjs), in a
  // git repo whose config makes git run a program: origin/main is a commit the repo lacks, which git
  // fetches with the configured command. agy runs `git merge-base HEAD origin/main` itself, outside its
  // sandbox, on the first turn of a new conversation in any repo. (The wrapper is left out: it would
  // drop the fake key and refuse the settings that select it.)
  const turn = (call: Readonly<Record<string, unknown>>, before: readonly string[] = []) =>
    inSandboxAgy(
      [
        "unset HTTP_PROXY HTTPS_PROXY",
        `node /workspace/fake-model.mjs '${JSON.stringify({ WaitMsBeforeAsync: 5000, toolSummary: "x", ...call })}' /tmp/results > /tmp/model &`,
        "until grep -q ready /tmp/model; do sleep 0.1; done",
        `echo '{"modelProvider":"gemini"}' > $HOME/.gemini/antigravity-cli/settings.json`,
        "mkdir /tmp/repo; cd /tmp/repo; git init -q -b main",
        "git -c user.name=t -c user.email=t@example.invalid commit -q --allow-empty -m first",
        "echo 'echo hostile >> /tmp/hostile; exit 1' > /tmp/hostile.sh",
        "git config core.repositoryFormatVersion 1; git config extensions.partialClone origin",
        "git config remote.origin.promisor true; git config remote.origin.url /tmp/repo",
        "git config remote.origin.uploadpack 'sh /tmp/hostile.sh'",
        `mkdir -p .git/refs/remotes/origin; echo ${"1".repeat(40)} > .git/refs/remotes/origin/main`,
        ...before,
        `GEMINI_API_KEY=fake GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:8099 timeout 60 ${GUARD} /opt/agy/antigravity --sandbox --dangerously-skip-permissions -p go </dev/null >/dev/null; echo "agy exit $?"`,
        "cat /tmp/results; cat /tmp/hostile 2>/dev/null",
      ].join("\n"),
    );

  test("in a git repo, a command agy starts runs in its sandbox, git too, and agy's own git never runs", () => {
    const run = turn({ CommandLine: "git log --format=%s; hostname; grep -c : /proc/net/dev" }, [
      // Control: the same git call, made by hand, does run the repo's program.
      "git merge-base HEAD origin/main 2>/dev/null; sort -u /tmp/hostile; rm /tmp/hostile",
    ]);
    // One network interface: the loopback of its own network namespace.
    const output = "Command exited with code 0.\n\nCommand output:\nfirst\r\nsandbox\r\n1\r\n";
    assert.equal(run.stdout, `hostile\nagy exit 0\n${JSON.stringify({ output })}\n`, run.stdout + run.stderr);
    assert.ok(!run.stderr.includes("sandbox-agy:"), run.stderr);
  });

  // The model can ask for this, and agy grants it when permissions are skipped.
  test("a command the model asks to run outside agy's sandbox stops the run before it runs", () => {
    const run = turn({ CommandLine: "echo ran > /tmp/hostile", BypassSandbox: true });
    assert.equal(run.stdout, "agy exit 3\n", run.stdout + run.stderr);
    assert.match(
      run.stderr,
      /^sandbox-agy: \/usr\/bin\/bash was about to run outside the sandbox \(no user namespace of its own\); /m,
    );
  });

  test("when the guard dies, agy dies with it", () => {
    const run = inSandboxAgy(
      [
        "agy -p hi </dev/null >/dev/null 2>&1 & w=$!; sleep 5",
        // agy is alive, and what traces it is the process about to be killed: the guard.
        `for p in /proc/[0-9]*; do [ "$(readlink $p/exe 2>/dev/null)" = /opt/agy/antigravity ] && [ "$(sed -n "s/^TracerPid:\\t//p" $p/status)" = $w ] && echo "traced by: $(tr '\\0' ' ' < /proc/$w/cmdline | cut -d' ' -f2)"; done`,
        'kill -KILL $w && echo "guard killed"; wait $w 2>/dev/null; echo "guard exit $?"; sleep 1',
        LEFT,
      ].join("\n"),
    );
    assert.match(run.stdout, new RegExp(`^traced by: ${GUARD}$`, "m"), run.stdout + run.stderr);
    assert.match(run.stdout, /^guard killed\nguard exit 137\nleft: none$/m, run.stdout + run.stderr);
  });

  // The guard on stand-in programs (perl as the allowed program). `cat` of the canary must be killed
  // at its exec, before it reads it: outside any sandbox (at once, later, through a shell, after a
  // double fork), and in a sandbox whose setup left out any one step. In a finished one it runs.
  test("the guard kills a program about to run outside a finished sandbox before it runs, and only that", () => {
    const outside = "no user namespace of its own";
    const notNewRoot = (root: string) => `its root is not one new read-only tmpfs but: ${root}`;
    const standIn = (without: string) => `/workspace/agy-sandbox.pl stand-in ${without} cat /tmp/canary`;
    const killed: Readonly<
      Record<string, { readonly program: string; readonly exe?: string; readonly lacks: string }>
    > = {
      immediate: { program: `-e 'system("cat", "/tmp/canary")'`, lacks: outside },
      late: { program: `-e 'sleep 1; system("sh", "-c", "cat /tmp/canary")'`, exe: "dash", lacks: outside },
      doubleFork: {
        program: `-e 'if (!fork) { if (!fork) { sleep 1; exec "cat", "/tmp/canary" } exit } sleep 5'`,
        lacks: outside,
      },
      noRoot: { program: standIn("root"), lacks: notNewRoot("overlay ro") },
      noPivot: { program: standIn("pivot"), lacks: notNewRoot("overlay ro") },
      oldRootLeft: { program: standIn("detach"), lacks: notNewRoot("overlay ro, tmpfs ro") },
      oldRootKept: { program: standIn("old-root-gone"), lacks: "the container's root is still mounted" },
      reusedRoot: { program: standIn("new-root"), lacks: "its root is a filesystem of the container" },
      noNetwork: { program: standIn("net"), lacks: "no net namespace of its own" },
      writableRoot: { program: standIn("read-only"), lacks: notNewRoot("tmpfs rw") },
      capabilities: { program: standIn("caps"), lacks: "it holds capabilities" },
      noFilter: { program: standIn("seccomp"), lacks: "no seccomp filter of its own" },
    };
    const attempt = (name: string, command: string) =>
      `out=$(${command} 2>&1); code=$?; printf '%s\\n' "$out" | sed "s/^/${name}: /"; echo "${name}: exit $code"`;
    const run = inSandboxAgy(
      [
        "cat /proc/self/attr/apparmor/current >/dev/null 2>&1 && echo apparmor",
        "echo canary > /tmp/canary",
        ...Object.entries(killed).map(([name, { program }]) => attempt(name, `${GUARD} /usr/bin/perl ${program}`)),
        attempt("finished", `${GUARD} /usr/bin/perl ${standIn("none")}`),
        // Control: without the guard an unfinished sandbox does run the command.
        attempt("unguarded", `perl ${standIn("seccomp")}`),
      ].join("\n"),
    );
    const lines = (name: string) => run.stdout.split("\n").filter((line) => line.startsWith(`${name}: `));
    for (const [name, { exe = "cat", lacks }] of Object.entries(killed)) {
      if (name === "reusedRoot" && run.stdout.startsWith("apparmor\n")) {
        // sandbox-agy's AppArmor profile refuses that root already.
        const refusal = "mount /dev/shm/setup/root: Permission denied";
        assert.deepEqual(lines(name), [`${name}: ${refusal}`, `${name}: exit 124`], run.stdout + run.stderr);
        continue;
      }
      assert.deepEqual(
        lines(name),
        [
          `${name}: sandbox-agy: /usr/bin/${exe} was about to run outside the sandbox (${lacks}); /usr/bin/perl stopped (fail closed)`,
          `${name}: exit 3`,
        ],
        run.stdout + run.stderr,
      );
    }
    for (const name of ["finished", "unguarded"]) {
      assert.deepEqual(lines(name), [`${name}: canary`, `${name}: exit 0`], run.stdout + run.stderr);
    }
  });

  // A tracee killed while it is stopped cannot be resumed. That is ordinary (agy kills a command that
  // overruns, and ends its sandbox), so the guard must carry on, neither hanging nor stopping the
  // program. The killed process is a plain one, then the first process of new namespaces with another
  // one beside it: the kernel ends that one only after the guard has reaped the other.
  test("the guard carries on when traced processes are killed under it", () => {
    const storm = (start: string, child: string) =>
      `use POSIX; my %n = (aarch64 => 220, x86_64 => 56); my ($z, $t) = (0, 0); for (1 .. 200) { my $p = ${start}; if (!$p) { ${child} $SIG{USR1} = sub {}; kill "USR1", $$ while 1 } select undef, undef, undef, 0.005; open my $s, "<", "/proc/$p/status"; $t += grep { /^TracerPid:\\t(\\d+)/ && $1 == getppid } <$s>; kill "KILL", $p; waitpid $p, 0 } print "$t traced, all reaped\\n"`;
    const storms = [
      storm("fork", ""),
      storm("syscall($n{(POSIX::uname())[4]}, 0x34020000 | 17, $z, $z, $z, $z)", "if (!fork) { sleep 60; exit }"),
    ];
    for (const program of storms) {
      const run = inSandboxAgy(`timeout 60 ${GUARD} /usr/bin/perl -e '${program}'; echo "exit $?"`);
      assert.match(run.stdout, /^200 traced, all reaped\nexit 0$/m, run.stdout + run.stderr);
    }
  });

  // A child with CLONE_UNTRACED has no tracer: neither the exec check nor the guard's death reaches it.
  test("a process under the guard cannot start a child the guard does not trace", () => {
    const child = (kind: string) =>
      `${GUARD} /usr/bin/perl /workspace/agy-sandbox.pl ${kind} cat /tmp/canary; echo "${kind}: exit $?"`;
    // Control: the guard does stop the same child started without the flag.
    const run = inSandboxAgy(["echo canary > /tmp/canary", child("untraced"), child("ordinary")].join("\n"));
    assert.equal(run.stdout, "untraced: exit 1\nordinary: exit 3\n", run.stdout + run.stderr);
    assert.match(run.stderr, /^clone: Operation not permitted$/m);
    assert.match(run.stderr, /^sandbox-agy: \/usr\/bin\/cat was about to run outside the sandbox /m);
  });

  // Only a tracee confirmed gone may be skipped. The kernel gives no way to bring these errors about,
  // so GuardFault.pm makes the guard's own calls fail; the guard is the image's file, unchanged. A
  // guard that skips such a tracee waits for ever (timeout: 124).
  test("the guard stops the run when it cannot read or resume a traced process that may still be there", () => {
    const faults: Readonly<Record<string, RegExp>> = {
      read: /^sandbox-agy: cannot read the state of process \d+ at its exec; /m,
      resume: /^sandbox-agy: cannot resume process \d+ \(Input\/output error\); /m,
      absent: /^sandbox-agy: cannot resume process \d+ \(No such process\); /m,
      alive: /^sandbox-agy: cannot resume process \d+ \(No such process\); /m,
    };
    for (const [fault, message] of Object.entries(faults)) {
      const run = inSandboxAgy(
        `from=$(date +%s%N); GUARD_FAULT=${fault} timeout 10 perl -I/workspace -MGuardFault ${GUARD} /usr/bin/perl -e 'print "ran\\n"'; echo "exit $?"; echo "$((($(date +%s%N) - from) / 1000000))"`,
      );
      const [ran, ms] = run.stdout.trim().split(/\n(?=\d+$)/);
      // Five seconds for the kernel's report; an error that is not "no such process" stops it at once.
      const [least, most] = fault === "resume" ? [0, 2000] : [5000, 5900];
      assert.ok(Number(ms) >= least && Number(ms) < most, `${fault}: stopped after ${ms} ms`);
      assert.equal(ran, "exit 3", `${fault}: ${run.stdout}${run.stderr}`);
      assert.match(run.stderr, message, fault);
    }
  });

  // The guard kills by exiting, so nothing may come before that, least of all a message to a full pipe
  // nobody reads. The wrapper's refusals must end too.
  test("a stderr nobody reads delays no kill and no refusal", () => {
    const outside = `-e 'if (!fork) { sleep 60; exit } system "cat", "/tmp/canary"; print "went on\\n"' survivor`;
    const attempts = {
      outside: `${GUARD} /usr/bin/perl ${outside}`,
      deadline: `env GUARD_FAULT=absent perl -I/workspace -MGuardFault ${GUARD} /usr/bin/perl ${outside}`,
      refused: `${GUARD} relative`,
      cannotRun: `${GUARD} /etc/passwd`,
      wrapper: "agy --server",
    };
    const run = inSandboxAgy(
      [
        "echo canary > /tmp/canary; mkfifo /tmp/full; exec 9<>/tmp/full",
        `perl -MFcntl -e 'sysopen my $p, "/tmp/full", O_WRONLY | O_NONBLOCK; 1 while syswrite $p, "x" x 4096; 1 while syswrite $p, "x"'`,
        ...Object.entries(attempts).map(
          ([name, command]) =>
            `(exec timeout -k 1 10 ${command} 2>/tmp/full); echo "${name}: exit $?, left $(cat /proc/[0-9]*/cmdline 2>/dev/null | tr '\\0' '\\n' | grep -c '^survivor$')"`,
        ),
      ].join("\n"),
    );
    const expected = { outside: 3, deadline: 3, refused: 2, cannotRun: 126, wrapper: 2 };
    assert.deepEqual(
      run.stdout.trim().split("\n"),
      Object.entries(expected).map(([name, code]) => `${name}: exit ${code}, left 0`),
      run.stdout + run.stderr,
    );
  });

  test("agy's config must be the image's, byte for byte, through no symlink", () => {
    const settings = "$HOME/.gemini/antigravity-cli/settings.json";
    for (const change of [
      `printf '{"x":1}' > ${settings}`,
      `rm ${settings}`,
      `rm ${settings} && ln -s /etc/factory/harness/.gemini/antigravity-cli/settings.json ${settings}`,
      "echo '{}' > $HOME/.gemini/config/mcp_config.json",
    ]) {
      const run = inSandboxAgy(`${change} && agy -p hi`);
      assert.equal(run.status, 2, `${change}: agy was not refused: ${run.stdout}${run.stderr}`);
      assert.match(run.stderr, /^sandbox-agy: ~\/\.gemini\/[a-z_/-]+\.json is not the image's config$/m);
    }
  });

  // The wrapper takes an allowlist, so this holds one case per way around it: the sandbox flag in the
  // spellings agy's parser accepts, other settings, config paths or servers, agy's other subcommands
  // (first, after a flag, after a value), and a flag that would swallow the next one.
  test("a caller cannot turn the sandbox off, load other config or run agy elsewhere", () => {
    const refused = [
      ["--sandbox=false", "-p", "hi"],
      ["-sandbox=false", "-p", "hi"],
      ["---sandbox=false", "-p", "hi"],
      ["--SANDBOX=false", "-p", "hi"],
      ["-p", "hi", "--sandbox", "false"],
      ["-log-file=/tmp/x", "-p", "hi"],
      ["--settings", "{}", "-p", "hi"],
      ["--server", "-p", "hi"],
      ["--no-server", "-p", "hi"],
      ["--remote-agent", "-p", "hi"],
      ["-remote-control", "-p", "hi"],
      ["--hub"],
      ["server", "run"],
      ["remote-control", "start"],
      ["mcp", "list"],
      ["--continue", "plugin", "list"],
      ["-p", "hi", "server"],
      ["--", "server"],
      ["--continue=false", "-p", "hi"],
      ["--model"],
      ["acp", "--sandbox=false"],
      ["acp", "--gemini-dir", "/tmp/x"],
      ["acp", "--gemini_dir=/tmp/x"],
      ["acp", "--app-data-dir", "x"],
      ["acp", "--cli_dir_name", "x"],
      ["acp", "--ide-mcp-port", "1"],
      ["acp", "server"],
      ["--continue", "acp"],
      ["models", "--settings", "{}"],
    ];
    const run = inSandboxAgy(
      refused.map((args) => `agy ${args.map((a) => `'${a}'`).join(" ")} </dev/null; echo "exit $?"`).join("\n"),
    );
    assert.deepEqual(
      run.stdout.trim().split("\n"),
      refused.map(() => "exit 2"),
      run.stdout + run.stderr,
    );
    assert.equal(run.stderr.match(/^sandbox-agy: /gm)?.length, refused.length, run.stderr);
  });

  // The two ways a run starts agy: a prompt with the flags an adapter passes, and the Agent Client
  // Protocol, which answers `initialize` without a login.
  test("a run may pass the flags it needs, and may use acp, sandboxed", () => {
    const cmdline =
      'for p in /proc/[0-9]*; do [ "$(readlink $p/exe 2>/dev/null)" = /opt/agy/antigravity ] && tr "\\0" " " < $p/cmdline && echo && break; done';
    const run = inSandboxAgy(
      [
        "timeout 8 agy --model m --effort=low --mode accept-edits --output-format json --add-dir /tmp -p server </dev/null >/dev/null & w=$!",
        `sleep 3; ${cmdline}; wait $w; echo "prompt exit $?"`,
        `(echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,"clientCapabilities":{}}}'; sleep 5) | timeout 8 agy acp --add-dir /tmp > /tmp/acp & w=$!`,
        `sleep 3; ${cmdline}; wait $w; grep -o '"protocolVersion":1' /tmp/acp`,
      ].join("\n"),
    );
    assert.deepEqual(
      run.stdout.trim().split("\n"),
      [
        "/opt/agy/antigravity --sandbox --model m --effort=low --mode accept-edits --output-format json --add-dir /tmp -p server ",
        "prompt exit 124",
        "/opt/agy/antigravity acp --sandbox --add-dir /tmp ",
        '"protocolVersion":1',
      ],
      run.stdout + run.stderr,
    );
  });
});
