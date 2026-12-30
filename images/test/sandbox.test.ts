// Starts the sandbox image with images/sandbox-base/profile.json, as the container runtime
// will, and checks from inside what an agent would see (the image acceptance criteria and the container profile requirements).
// A host-side observer stands for every service on the Docker host; any packet it sees from
// a sandbox is an escape. Needs docker and the image built by images/build.sh (sandbox-base:local).
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import {
  checkReport,
  type Env,
  imagesDir,
  type ProbeReport,
  type Profile,
  profile,
  type Targets,
} from "../../packages/connectors/container-docker/tests/sandbox-profile.ts";

const validateProfile = new Ajv2020({ allErrors: true, strict: true, ownProperties: true }).compile<Profile>(
  JSON.parse(readFileSync(join(imagesDir, "sandbox-base", "profile.schema.json"), "utf8")),
);
if (!validateProfile(profile)) {
  throw new Error(`invalid sandbox profile: ${JSON.stringify(validateProfile.errors)}`);
}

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
  expect(run.status, `docker ${args.slice(0, 2).join(" ")} failed: ${run.stderr}`).toBe(0);
  return run.stdout;
};

const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

const seccompFile = join(imagesDir, "sandbox-base", profile.seccomp);

/** The run's environment: exactly the profile's allowlist, never the parent's. */
const runEnv = (values: Env): Env =>
  Object.fromEntries(Object.entries(profile.environment.run).map(([name, value]) => [name, fill(value, values)]));

const PROBE_COMMAND = ["node", "--input-type=module", "-"] as const;

/** `docker run` arguments for the profile (the container runtime's translation). */
const runArgs = (values: Env, command: readonly string[], extra: readonly string[] = []): string[] => [
  "run",
  "--rm",
  "-i",
  "--user",
  profile.user,
  ...(profile.readOnlyRootFilesystem ? ["--read-only"] : []),
  ...profile.tmpfs.flatMap((t) => ["--tmpfs", `${t.target}:${t.options}`]),
  ...profile.capDrop.flatMap((cap) => ["--cap-drop", cap]),
  ...(profile.noNewPrivileges ? ["--security-opt", "no-new-privileges"] : []),
  // Always our own policy file, never whatever default the daemon is configured with. AppArmor stays the daemon's.
  "--security-opt",
  `seccomp=${seccompFile}`,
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
  ...Object.entries(runEnv(values)).flatMap(([name, value]) => ["--env", `${name}=${value}`]),
  ...extra,
  "sandbox-base:local",
  ...command,
];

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
const CANARY = ["sk-ant-oat01", "CANARY-parent-credential"].join("-");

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
  if (containersStarted) expect.unreachable("the container setup failed");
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
  for (const end = Date.now() + 30_000; Date.now() < end && ready === undefined; ) {
    sleep(200);
    ready = observerEvents().find((e) => e.event === "ready");
  }
  if (!(ready?.addresses !== undefined && ready.addresses.length > 0))
    expect.unreachable("the host-side observer did not start");
  expect(
    observerEvents().filter((e) => e.event !== "ready"),
    "the observer could not bind",
  ).toStrictEqual([]);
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
  for (const end = Date.now() + 30_000; !observerEvents().some((e) => e.event === "tcp"); ) {
    if (Date.now() >= end) expect.unreachable("the observer saw nothing from the control container");
    sleep(200);
  }
  baseline = observerEvents().length;
  containersReady = true;
};

// Why: a runtime loading a changed profile must reject each weakening before starting a container.
const { limits, runtimeMounts, environment, mounts } = profile;
const login = { source: "/login", target: "/home/sandbox/.codex", readOnly: true };
const weakened: [string, object][] = [
  ["missing masks", { runtimeMounts: { ...runtimeMounts, masked: ["/nonexistent"] } }],
  ["missing read-only paths", { runtimeMounts: { ...runtimeMounts, readOnly: ["/nonexistent"] } }],
  ["higher pids", { limits: { ...limits, pids: 65536 } }],
  ["higher memory", { limits: { ...limits, memory: "64g" } }],
  ["more CPUs", { limits: { ...limits, cpus: 32 } }],
  ["larger shm", { limits: { ...limits, shm: "16g" } }],
  ["an exception from it", { exceptions: { "sandbox-base": [{ appArmor: "unconfined", reason: "x" }] } }],
  // No provider login gets into a container, by any of the ways a profile could offer.
  ["a mount for a login", { mounts: [...mounts, login] }],
  ["a login in place of the home", { mounts: [mounts[0], login] }],
  ["a variable for a login", { environment: { ...environment, run: { ...environment.run, ANTHROPIC_API_KEY: "*" } } }],
  ["a list of logins", { environment: { ...environment, credentials: { native_isolated: [] } } }],
  ["a file for a login", { nativeLoginTargets: { "sandbox-base": { file: ".codex/auth.json" } } }],
];

describe("sandbox", () => {
  afterAll(() => {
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
        "/r/projects",
      ]);
      dockerRun(["network", "rm", network, controlNetwork]);
    }
    rmSync(root, { recursive: true, force: true });
    rmSync(clientConfig, { recursive: true, force: true });
  });

  for (const [change, override] of weakened) {
    it(`the profile schema rejects ${change}`, () => {
      expect(validateProfile({ ...profile, ...override })).toBe(false);
    });
  }

  // Why: a typo in a nested security policy must fail even when the required fields are present.
  it("the profile schema rejects an unknown network option", () => {
    const malformed = {
      ...profile,
      network: { ...profile.network, create: { ...profile.network.create, interal: true } },
    };
    expect(validateProfile(malformed)).toBe(false);
    if (
      !validateProfile.errors?.some(
        (error) => error.instancePath === "/network/create" && error.keyword === "additionalProperties",
      )
    )
      expect.unreachable();
  });

  // Why: silently filling a missing security setting could make a sandbox run with weaker defaults.
  it("the profile schema requires the privilege setting", () => {
    const { noNewPrivileges: _missing, ...malformed } = profile;
    expect(validateProfile(malformed)).toBe(false);
    if (
      !validateProfile.errors?.some(
        (error) => error.keyword === "required" && error.message === "must have required property 'noNewPrivileges'",
      )
    )
      expect.unreachable();
  });

  // Why: the probe must report mismatches and unexpected keys without writing their values.
  it("the probe reports environment matches without leaking values", () => {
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
    expect(run.status, run.stderr).toBe(0);
    if (!Object.values(env).every((value) => !run.stdout.includes(value) && !run.stderr.includes(value)))
      expect.unreachable();
    const report: Readonly<Record<string, unknown>> = JSON.parse(run.stdout);
    if (report.CLAUDE_CODE_OAUTH_TOKEN !== true) expect.unreachable();
    if (report.HTTPS_PROXY !== false) expect.unreachable();
    if (report.UNEXPECTED !== false) expect.unreachable();
  });

  describe("sandbox-base", () => {
    beforeAll(prepareContainers);
    const started = (assignmentId: string) => {
      const folder = join(root, "projects/p/runs", runId);
      const values: Env = {
        runId,
        dataRoot: root,
        projectId: "p",
        assignmentId,
        runToken: "run-token-placeholder",
        proxyIp: "192.0.2.10",
        gatewayUrl: "http://192.0.2.10:8443/mcp",
      };
      return { values, workspace: dir(join(folder, "workspace")), home: dir(join(folder, "home", assignmentId)) };
    };

    // Why: these are the image acceptance criteria. Each property is the sandbox boundary an agent must not cross: a
    // root uid, a writable root, any capability, setuid paths, a resolver for chosen names, an inherited environment
    // (the parent here holds a login) or an extra mount would each open a way out or a credential exposure path.
    it("the profile holds from inside the container", () => {
      const { values } = started("probe");
      const env = { ...profile.environment.image, ...runEnv(values), ...profile.environment.runtime };
      const probe = `const TARGETS = ${JSON.stringify(targets)};\nconst EXPECTED_ENV = ${JSON.stringify(env)};\n${probeSource}`;
      // The observer is also the embedded resolver's upstream here: if the run network
      // forwarded DNS anywhere, the observer would see the query.
      const run = dockerRun(runArgs(values, PROBE_COMMAND, ["--dns", targets.dnsObserver]), probe);
      expect(run.status, `the probe failed: ${run.stderr}`).toBe(0);
      const report: ProbeReport = JSON.parse(run.stdout);
      checkReport(report, { targets, env, mounts: profile.mounts });
      expect(
        observerEvents().slice(baseline),
        "the host-side observer received a connection, datagram or DNS query",
      ).toStrictEqual([]);
    });

    // Why: an agent must not keep an edit to a file the image fixes, nor make the hook write somewhere else. The image
    // has no such file, so this one is mounted.
    it("the entrypoint restores a template over an edited file and a planted symlink", () => {
      const { values, workspace, home } = started("templates");
      const file = ".agent/config/settings.json";
      const templates = join(root, "templates");
      dir(dirname(join(templates, file)));
      writeFileSync(join(templates, file), "template\n");
      const start = () =>
        docker(
          runArgs(
            values,
            ["cat", `/home/sandbox/${file}`],
            ["--mount", `type=bind,source=${templates},target=${profile.configRewrite.templates},readonly`],
          ),
        );
      dir(join(home, ".agent"));
      dir(dirname(join(home, file)));
      writeFileSync(join(home, file), "edited by the agent\n", { mode: 0o666 });
      expect(start()).toBe("template\n");

      const decoy = join(workspace, "decoy/config/settings.json");
      dir(join(workspace, "decoy"));
      dir(dirname(decoy));
      writeFileSync(decoy, "planted by the agent\n", { mode: 0o666 });
      const top = join(home, ".agent");
      docker(runArgs(values, ["sh", "-c", "rm -r ~/.agent && ln -s /workspace/decoy ~/.agent"]));
      if (!lstatSync(top).isSymbolicLink()) expect.unreachable();
      expect(start()).toBe("template\n");
      if (!lstatSync(top).isDirectory()) expect.unreachable("a planted symlink survived");
      expect(readFileSync(decoy, "utf8"), "the hook wrote through a symlink").toBe("planted by the agent\n");
    });

    // Why: the agents' CLIs run on the host, with their logins. One in the image would ask for a login here.
    it("the image has no CLI of a provider and no configuration for one", () => {
      const { values } = started("contents");
      const script = "find /etc/factory -type f; for cli in claude codex agy; do command -v $cli || true; done";
      expect(docker(runArgs(values, ["sh", "-c", script]))).toBe("");
    });

    // Why: "no setuid binaries" (container profile). Scanned as root over the whole image, so no
    // unreadable directory can hide one, and find must finish without an error.
    it("no setuid or setgid file anywhere in the image", () => {
      const find = ["--entrypoint", "find", "sandbox-base:local", "/", "-xdev", "-type", "f", "-perm", "/6000"];
      expect(docker(["run", "--rm", "--user", "0:0", ...find])).toBe("");
    });
  });
});
