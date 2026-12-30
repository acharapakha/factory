// The access matrix, probed from temporary containers on the networks each future
// service will join. check.sh runs it against the running stack; it prints one `ok`
// line, or a FAIL line per broken rule, and removes what it started either way.
// A refused path counts only next to a control: the same listener answering where it
// should, in the same round. A FAIL line names the rule, never a resolved value.
// Linux Docker Engine keeps unrelated networks apart. OrbStack does not: a container
// with any normal network reaches published ports and other bridges, so there only
// internal-only and isolated networks are boundaries.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";

import { answer, type Probe } from "./check-peer.ts";
import { forDocker, forStack } from "./command.ts";

const run = promisify(execFile);
// What may be printed: a sentence written here. Docker's and Node's own errors can quote values.
class Refusal extends Error {}
const command = async (args: string[]) => {
  try {
    const env = args[0] === "compose" ? forStack(process.env) : forDocker(process.env);
    return (await run("docker", args, { cwd: import.meta.dirname, env, timeout: 60_000 })).stdout.trim();
  } catch {
    const words = args[0] === "compose" || args[0] === "network" ? 2 : 1;
    throw new Refusal(`docker ${args.slice(0, words).join(" ")} failed`);
  }
};
// An interrupt starts nothing new: what is running finishes, then cleanup removes it all.
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    interrupted = true;
  });
}
const docker = async (...args: string[]) => {
  if (interrupted) throw new Refusal("interrupted");
  return command(args);
};

let project = "";
let engine = "";
let orbstack = false;

// Every temporary name and label carries this run's own ID, so cleanup can never take
// another run's containers, not even one checking the same project.
const run_id = randomUUID();
const label = `factory.stack-check=${run_id}`;
const scoped = (name: string) => `check-${run_id}-${name}`;
async function cleanup() {
  const containers = await command(["ps", "-aq", "--filter", `label=${label}`]);
  if (containers) await command(["rm", "-f", "-v", ...containers.split("\n")]);
  const networks = await command(["network", "ls", "-q", "--filter", `label=${label}`]);
  if (networks) await command(["network", "rm", ...networks.split("\n")]);
}

// The networks only the future services will use.
const isolated = ["ipv4", "ipv6"].flatMap((ip) => ["-o", `com.docker.network.bridge.gateway_mode_${ip}=isolated`]);
const temporary: Record<string, string[]> = {
  control: ["--internal", ...isolated],
  egress: [],
  "sandbox-run": ["--internal", ...isolated],
  "sandbox-other": ["--internal", ...isolated],
};

// The future supervisor joins the api's networks and migrate only one of them, so the
// api's refusals cover all three.
const peers = {
  api: ["data", "telemetry", "control"],
  worker: ["data", "orchestration", "telemetry", "control", "egress"],
  runner: ["orchestration", "telemetry", "control", "egress"],
  proxy: ["data", "telemetry", "control", "egress", "sandbox-run"],
  sandbox: ["sandbox-run"],
  other: ["sandbox-other"],
  insider: ["temporal-db"], // no service's place: it shows the isolated addresses are live
};
type Peer = keyof typeof peers;
const runnerEnv = ["PATH", "NODE_VERSION", "YARN_VERSION", "UV_THREADPOOL_SIZE"];
type Vantage = Peer | "host";

const failures: string[] = [];
interface Check {
  from: Vantage;
  probe: Probe;
  expect: boolean | string;
  what: string;
}
async function ask(from: Vantage, probes: Probe[]): Promise<(boolean | string)[]> {
  if (from === "host") return Promise.all(probes.map(answer));
  const out = await docker("exec", scoped(from), "node", "/check-peer.ts", "probe", JSON.stringify(probes));
  return JSON.parse(out) as (boolean | string)[];
}
/** Answers every check at once, each vantage's in one go. */
async function answers<T extends { from: Vantage; probe: Probe }>(checks: T[]) {
  const results = await Promise.all(
    [...new Set(checks.map((c) => c.from))].map(async (from) => {
      const mine = checks.filter((c) => c.from === from);
      const got = await ask(
        from,
        mine.map((c) => c.probe),
      );
      return mine.map((check, i) => ({ check, got: got[i] }));
    }),
  );
  return results.flat();
}
function judge(results: { check: Check; got: boolean | string | undefined }[]) {
  for (const { check, got } of results) {
    // For a name, only whether it resolved matters, not to what.
    const seen = check.probe.kind === "resolve" ? got !== "" : got;
    if (seen !== check.expect) failures.push(check.what);
  }
}

// Stand-ins for a model server on the host: one on loopback, and on Linux one on the
// bridge gateway that `host-gateway` names.
async function listener(address: string) {
  const server = createServer((socket) => socket.on("error", () => {}).end("stub\n")).listen(0, address);
  await once(server, "listening");
  server.unref();
  return (server.address() as AddressInfo).port;
}

// The stack's listeners, and for each a vantage that may reach it by name.
const services = {
  postgres: { ports: [5432], witness: "api" },
  temporal: { ports: [7233, 7243], witness: "runner" },
  "temporal-ui": { ports: [8080], witness: "runner" },
  nats: { ports: [4222], witness: "api" },
  jaeger: { ports: [4317, 4318, 16686], witness: "api" },
} satisfies Record<string, { ports: number[]; witness: Peer }>;
type Service = keyof typeof services;
const names = Object.keys(services) as Service[];

async function matrix() {
  const config = JSON.parse(await docker("compose", "config", "--format", "json")) as {
    name: string;
    services: Record<
      string,
      {
        image: string;
        network_mode?: string;
        networks?: Record<string, unknown>;
        environment?: Record<string, string>;
      }
    >;
  };
  engine = await docker("info", "--format", "{{.OperatingSystem}}");
  orbstack = engine === "OrbStack";
  if (!orbstack && (process.platform !== "linux" || engine === "Docker Desktop")) {
    throw new Refusal(`access rules are known for OrbStack and Linux Docker Engine only, not ${engine}`);
  }
  project = config.name;
  // Linux needs the mapping to name the host. A sandbox gets it everywhere, to show it opens nothing.
  const mapped: Peer[] = orbstack ? ["sandbox"] : ["worker", "runner", "proxy", "sandbox"];

  const loopback = await listener("127.0.0.1");
  const bridge = orbstack
    ? "127.0.0.1"
    : await docker("network", "inspect", "bridge", "-f", "{{(index .IPAM.Config 0).Gateway}}");
  const gateway = orbstack ? loopback : await listener(bridge);
  const model = `host.docker.internal:${gateway}`;
  const token = randomUUID();
  const revoked = randomUUID();

  for (const [name, options] of Object.entries(temporary)) {
    await docker("network", "create", "--label", label, ...options, scoped(name));
  }
  const image = config.services["trace-gate"]?.image ?? "";
  const started = await Promise.allSettled(
    (Object.entries(peers) as [Peer, string[]][]).map(([peer, networks]) =>
      docker(
        "run",
        "-d",
        "--init",
        "--name",
        scoped(peer),
        "--label",
        label,
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges:true",
        "--read-only",
        // Name lookups that are bound to fail must not hold up the others.
        "-e",
        "UV_THREADPOOL_SIZE=64",
        ...networks.flatMap((n) => ["--network", n in temporary ? scoped(n) : `${project}_${n}`]),
        ...(mapped.includes(peer) ? ["--add-host", "host.docker.internal:host-gateway"] : []),
        ...["-v", `${join(import.meta.dirname, "check-peer.ts")}:/check-peer.ts:ro`],
        image,
        "node",
        "/check-peer.ts",
        ...(peer === "proxy" ? ["proxy", model, token, revoked] : ["listen"]),
      ),
    ),
  );
  // Settled first, so that a failure cannot leave a container starting behind cleanup's back.
  const rejected = started.find((result) => result.status === "rejected");
  if (rejected) throw rejected.reason;
  // The runner gets no credential: nothing but these variables and the probe script.
  const [runner] = JSON.parse(await docker("inspect", scoped("runner"))) as [
    { Config: { Env: string[] }; Mounts: { Destination: string; RW: boolean }[] },
  ];
  for (const name of runner.Config.Env.map((entry) => entry.split("=", 1)[0] ?? "")) {
    if (!runnerEnv.includes(name)) failures.push(`runner: environment variable ${name} is not on the allowed list`);
  }
  if (runner.Mounts.some((m) => m.Destination !== "/check-peer.ts" || m.RW)) {
    failures.push("runner: has a mount besides the read-only probe script");
  }
  for (const [peer, port] of [
    ["proxy", 3128],
    ["other", 9000],
  ] as const) {
    let listening = false;
    for (let tries = 0; !listening && tries < 20; tries++) {
      [listening] = (await ask(peer, [{ kind: "tcp", host: "127.0.0.1", port }])) as [boolean];
    }
    if (!listening) throw new Error(`the temporary ${peer} did not start listening`);
  }

  // A container on a network it was not given, or missing one, fails: an unexpected
  // address is a way in that nothing below would probe.
  const ids = (await docker("ps", "-aq", "--filter", `label=com.docker.compose.project=${project}`)).split("\n");
  const inspected = JSON.parse(await docker("inspect", ...ids, scoped("other"))) as {
    Config: { Labels: Record<string, string> };
    State: { Running: boolean };
    NetworkSettings: { Networks: Record<string, { IPAddress: string }> };
  }[];
  for (const { Config, NetworkSettings } of inspected) {
    const service = Config.Labels["com.docker.compose.service"];
    if (!service) continue; // the other sandbox is not part of the stack
    const spec = config.services[service];
    const mode = spec?.network_mode;
    let wanted = Object.keys(spec?.networks ?? {}).map((key) => `${project}_${key}`);
    if (mode === "none") wanted = ["none"];
    if (mode?.startsWith("service:")) wanted = [];
    if (!spec || Object.keys(NetworkSettings.Networks).sort().join() !== wanted.sort().join()) {
      failures.push(`${service}: its live networks differ from the configured ones`);
    }
  }
  const live = new Map(
    inspected
      .filter((c) => c.State.Running && c.Config.Labels["com.docker.compose.oneoff"] !== "True")
      .map((c) => [c.Config.Labels["com.docker.compose.service"] ?? "other", c.NetworkSettings.Networks]),
  );
  const address = (service: string, key: string, network: string) => {
    const ip = live.get(service)?.[network]?.IPAddress;
    if (!ip) throw new Refusal(`no address for ${service} on ${key}, so a refused path there would prove nothing`);
    return ip;
  };
  const addresses = names.map(
    (service) =>
      [
        service,
        Object.keys(config.services[service]?.networks ?? {}).map(
          (key) => [key, address(service, key, `${project}_${key}`)] as const,
        ),
      ] as const,
  );
  const ips = new Map(addresses);
  const otherIp = address("other", "its sandbox network", scoped("sandbox-other"));
  const [hostIp] = (await ask("runner", [{ kind: "resolve", host: "host.docker.internal" }])) as [string];
  if (!hostIp) throw new Refusal("host.docker.internal does not resolve for the runner");

  const published: { service: Service; port: number; at: number }[] = [];
  for (const service of names) {
    for (const port of services[service].ports.filter((p) => p !== 7243)) {
      const at = Number((await docker("compose", "port", service, String(port))).split(":").pop());
      if (!at) throw new Refusal(`no published port for ${service}:${port}`);
      published.push({ service, port, at });
    }
  }

  const checks: Check[] = [];
  const tcp = (from: Vantage, host: string, port: number, expect: boolean, what: string) =>
    checks.push({ from, probe: { kind: "tcp", host, port }, expect, what });
  const refused = (from: Vantage, host: string, port: number, target: string) =>
    tcp(from, host, port, false, `${from} must not reach ${target}`);
  const control = (from: Vantage, host: string, port: number, target: string) =>
    tcp(from, host, port, true, `control: ${from} must reach ${target}`);
  const resolves = (from: Vantage, host: string, expect: boolean, what: string) =>
    checks.push({ from, probe: { kind: "resolve", host }, expect, what });
  // Every way to a service: its name, each of its addresses, and its published ports.
  const ways = (service: Service) => [
    ...services[service].ports.flatMap((port) => [
      { host: service as string, port, target: `${service}:${port} by name` },
      // Addresses on temporal-db are left to the isolated list below, which never accepts one.
      ...(ips.get(service) ?? [])
        .filter(([key]) => key !== "temporal-db")
        .map(([key, host]) => ({ host, port, target: `${service}:${port} by its address on ${key}` })),
    ]),
    ...published
      .filter((p) => p.service === service)
      .map(({ port, at }) => ({ host: hostIp, port: at, target: `${service}:${port} published` })),
  ];
  const closed = (from: Peer, ...targets: Service[]) => {
    for (const { host, port, target } of targets.flatMap(ways)) refused(from, host, port, target);
  };

  // Controls: every listener answers by name and on its published port, and the host
  // stand-ins answer the host.
  for (const service of names) {
    for (const port of services[service].ports) {
      control(services[service].witness, service, port, `${service}:${port} by name`);
    }
  }
  for (const { service, port, at } of published) control("host", "127.0.0.1", at, `${service}:${port} published`);
  control("host", "127.0.0.1", loopback, "the host listener on loopback");
  control("host", bridge, gateway, "the host model address");

  // Allowed paths that the controls above do not already show.
  control("runner", "jaeger", 4318, "jaeger:4318");

  // Internal-only services reach neither Temporal nor anything off their networks.
  resolves(
    "runner",
    "example.com",
    true,
    "control: the runner must resolve an upstream name (is this machine offline?)",
  );
  closed("api", "temporal", "temporal-ui");
  refused("api", hostIp, loopback, "the host listener on loopback");
  refused("api", hostIp, gateway, "the host model address");
  resolves("api", "example.com", false, "api must not resolve an upstream name");

  // A sandbox reaches no service, host or name outside its run. Its host mapping can name
  // another address than the runner's, so the name is tried too.
  closed("sandbox", ...names);
  for (const { service, port, at } of published) {
    refused("sandbox", "host.docker.internal", at, `${service}:${port} published, by the host name`);
  }
  for (const host of ["host.docker.internal", hostIp]) {
    for (const port of new Set([loopback, gateway])) refused("sandbox", host, port, "a listener on the host");
  }
  resolves("api", "postgres", true, "control: api must resolve postgres");
  resolves("runner", "temporal", true, "control: runner must resolve temporal");
  resolves("other", scoped("other"), true, "control: the other sandbox must resolve its own name");
  for (const [host, what] of [
    ["postgres", "postgres"],
    ["temporal", "temporal"],
    [scoped("other"), "the other run's sandbox"],
    ["example.com", "an upstream name"],
  ] as const) {
    resolves("sandbox", host, false, `sandbox must not resolve ${what}`);
  }

  // Nothing outside an isolated network reaches an address on it, another run's sandbox
  // included, and the host is tried on both engines: a connection always fails the check.
  // A refusal to the host is evidence only if the host reaches the same kind of network
  // without isolation, which OrbStack cannot promise: it routes the host to only some
  // bridges. Internal and the gateway modes carry the rule either way.
  const sealedNetworks = ["temporal-db", "control", "sandbox-run", "sandbox-other"];
  const flags = await docker(
    "network",
    "inspect",
    ...sealedNetworks.map((key) => (key in temporary ? scoped(key) : `${project}_${key}`)),
    "-f",
    [
      "{{.Internal}}",
      ...["ipv4", "ipv6"].map((ip) => `{{index .Options "com.docker.network.bridge.gateway_mode_${ip}"}}`),
    ].join(" "),
  );
  flags.split("\n").forEach((line, i) => {
    if (line !== "true isolated isolated") failures.push(`${sealedNetworks[i]}: not internal with isolated gateways`);
  });
  const hostControl =
    !orbstack &&
    (await answer({ kind: "tcp", host: address("postgres", "data", `${project}_data`), port: 5432 })) === true;
  const temporalDb = (service: Service) => address(service, "temporal-db", `${project}_temporal-db`);
  const outside: Vantage[] = [...(Object.keys(peers) as Peer[]), "host"];
  for (const [host, port, witness, target] of [
    [temporalDb("postgres"), 5432, "insider", "postgres:5432 on the isolated temporal-db"],
    [temporalDb("temporal"), 7233, "insider", "temporal:7233 on the isolated temporal-db"],
    [temporalDb("temporal"), 7243, "insider", "temporal:7243 on the isolated temporal-db"],
    [otherIp, 9000, "other", "another run's sandbox"],
  ] as const) {
    control(witness, host, port, target);
    for (const from of outside) if (from !== witness) refused(from, host, port, target);
  }

  // The host's model server: OrbStack reaches loopback, Linux only the gateway.
  for (const from of ["runner", "worker"] as const) {
    tcp(
      from,
      "host.docker.internal",
      loopback,
      orbstack,
      `${from} must ${orbstack ? "" : "not "}reach a host listener on loopback`,
    );
    control(from, "host.docker.internal", gateway, "the host model address");
  }

  // The sandbox's one way out.
  for (const [what, held, target, status] of [
    ["to an allowed destination", token, model, "200"],
    ["with a wrong token", "wrong", model, "407"],
    ["for a revoked run", revoked, model, "403"],
    ["to a forbidden destination", token, "temporal:7233", "403"],
  ] as const) {
    checks.push({
      from: "sandbox",
      probe: { kind: "tunnel", proxy: scoped("proxy"), token: held, target },
      expect: status,
      what: `sandbox CONNECT ${what} must get ${status}`,
    });
  }

  // Paths between networks that share nothing: Linux blocks them, OrbStack does not.
  const unshared = [
    { from: "runner", to: "postgres" },
    { from: "runner", to: "nats" },
    { from: "proxy", to: "temporal" },
    { from: "proxy", to: "temporal-ui" },
  ] as const;
  const crossings = unshared.flatMap(({ from, to }) =>
    ways(to).map(({ host, port, target }) => ({
      from,
      to,
      target,
      probe: { kind: "tcp", host, port } as const,
    })),
  );

  const [ruled, crossed] = await Promise.all([answers(checks), answers(crossings)]);
  judge(ruled);
  const open = crossed.filter(({ got }) => got === true).map(({ check }) => check);
  if (!orbstack) for (const { from, target } of open) failures.push(`${from} must not reach ${target}`);

  // Wherever a client can open a socket to a server with logins, the server asks for one:
  // the worker on its own network, and the runner at every address it got through to.
  const database = config.services.postgres?.environment?.POSTGRES_DB;
  if (!database) throw new Refusal("postgres has no POSTGRES_DB");
  const session = (from: Peer, to: "postgres" | "nats", host: string, port: number, target: string): Check => ({
    from,
    probe: to === "postgres" ? { kind: to, host, port, database } : { kind: to, host, port },
    expect: true,
    what: `a session without a login from ${from} to ${target} must be asked for one`,
  });
  judge(
    await answers([
      session("worker", "postgres", "postgres", 5432, "postgres:5432 by name"),
      session("worker", "nats", "nats", 4222, "nats:4222 by name"),
      ...open.flatMap(({ from, to, probe, target }) =>
        from === "runner" && (to === "postgres" || to === "nats")
          ? [session(from, to, probe.host, probe.port, target)]
          : [],
      ),
    ]),
  );

  if (failures.length) return;
  console.log(`ok    networks: access rules hold on ${engine}; host model at host.docker.internal`);
  if (!hostControl) {
    console.log("      host to isolated addresses: refused, but with no control that is no evidence;");
    console.log("      their Internal flag and gateway modes carry this rule");
  }
  const accepted = [...new Set(open.map(({ from, to }) => `${from} -> ${to}`))].sort();
  if (accepted.length) console.log(`      OrbStack also opens (accepted): ${accepted.join(", ")}`);
}

try {
  await matrix();
} catch (error) {
  failures.push(error instanceof Refusal ? error.message : "the access checks could not run");
} finally {
  await cleanup().catch(() => failures.push("could not remove the temporary containers and networks"));
}
for (const failure of failures) console.error(`FAIL  networks: ${failure}`);
process.exitCode = interrupted ? 130 : failures.length ? 1 : 0;
