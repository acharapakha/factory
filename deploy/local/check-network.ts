// The access matrix, probed from temporary containers on the networks each future
// service will join. check.sh runs it against the running stack; it prints one `ok`
// line, or a FAIL line per broken rule, and removes what it started either way.
// Linux Docker Engine keeps unrelated networks apart. OrbStack does not: a container
// with any normal network reaches published ports and other bridges, so there only
// internal-only and isolated networks are boundaries.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { type AddressInfo, createServer, connect as open } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";

import type { Probe } from "./check-peer.ts";

const run = promisify(execFile);
const command = async (args: string[]) =>
  (await run("docker", args, { cwd: import.meta.dirname, timeout: 60_000 })).stdout.trim();
// An interrupt starts nothing new: what is running finishes, then cleanup removes it all.
let interrupted = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    interrupted = true;
  });
}
const docker = async (...args: string[]) => {
  if (interrupted) throw new Error("interrupted");
  return command(args);
};

const config = JSON.parse(await docker("compose", "config", "--format", "json")) as {
  name: string;
  services: Record<string, { image: string }>;
};
const project = config.name;
const engine = await docker("info", "--format", "{{.OperatingSystem}}");
const orbstack = engine === "OrbStack";
if (!orbstack && (process.platform !== "linux" || engine === "Docker Desktop")) {
  console.error(`FAIL  networks: access rules are known for OrbStack and Linux Docker Engine only, not ${engine}`);
  process.exit(1);
}

// Temporary names carry the project, so two checkouts can be checked at once.
const label = `factory.stack-check=${project}`;
const scoped = (name: string) => `${project}-check-${name}`;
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

const peers = {
  api: ["data", "telemetry", "control"],
  supervisor: ["data", "telemetry", "control"],
  migrate: ["data"],
  worker: ["data", "orchestration", "telemetry", "control", "egress"],
  runner: ["orchestration", "telemetry", "control", "egress"],
  proxy: ["data", "telemetry", "control", "egress", "sandbox-run"],
  sandbox: ["sandbox-run"],
  other: ["sandbox-other"],
};
type Peer = keyof typeof peers;
// Linux needs the mapping to name the host. A sandbox gets it everywhere, to show it opens nothing.
const mapped: Peer[] = orbstack ? ["sandbox"] : ["worker", "runner", "proxy", "sandbox"];

const failures: string[] = [];
interface Check {
  from: Peer;
  probe: Probe;
  expect: boolean | string;
  what: string;
}
async function ask(from: Peer, probes: Probe[]): Promise<(boolean | string)[]> {
  const out = await docker("exec", scoped(from), "node", "/check-peer.ts", "probe", JSON.stringify(probes));
  return JSON.parse(out) as (boolean | string)[];
}
/** Answers every check, each peer's in one go. */
async function answers<T extends { from: Peer; probe: Probe }>(checks: T[]) {
  const results = await Promise.all(
    (Object.keys(peers) as Peer[]).map(async (from) => {
      const mine = checks.filter((c) => c.from === from);
      const got = mine.length
        ? await ask(
            from,
            mine.map((c) => c.probe),
          )
        : [];
      return mine.map((check, i) => ({ check, got: got[i] }));
    }),
  );
  return results.flat();
}

// Stand-ins for a model server on the host: one on loopback, and on Linux one on the
// bridge gateway that `host-gateway` names.
async function listener(address: string) {
  const server = createServer((socket) => socket.on("error", () => {}).end("stub\n")).listen(0, address);
  await once(server, "listening");
  server.unref();
  return (server.address() as AddressInfo).port;
}

async function matrix() {
  await cleanup(); // an interrupted run may have left its containers
  const loopback = await listener("127.0.0.1");
  const gateway = orbstack
    ? loopback
    : await listener(await docker("network", "inspect", "bridge", "-f", "{{(index .IPAM.Config 0).Gateway}}"));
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
  const refused = started.find((result) => result.status === "rejected");
  if (refused) throw refused.reason;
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

  // Every address of every stack service, on each of its networks.
  const ids = (await docker("compose", "ps", "-q")).split("\n");
  const inspected = JSON.parse(await docker("inspect", ...ids, scoped("other"))) as {
    Config: { Labels: Record<string, string> };
    NetworkSettings: { Networks: Record<string, { IPAddress: string }> };
  }[];
  const addresses: Record<string, Record<string, string>> = {};
  for (const { Config, NetworkSettings } of inspected) {
    addresses[Config.Labels["com.docker.compose.service"] ?? "other"] = Object.fromEntries(
      Object.entries(NetworkSettings.Networks).map(([network, at]) => [network, at.IPAddress]),
    );
  }
  const ips = (service: string) => Object.values(addresses[service] ?? {}).filter(Boolean);
  const [hostIp] = (await ask("runner", [{ kind: "resolve", host: "host.docker.internal" }])) as [string];
  if (!hostIp) throw new Error("host.docker.internal does not resolve for the runner");

  const services: Record<string, number[]> = {
    postgres: [5432],
    temporal: [7233, 7243],
    "temporal-ui": [8080],
    nats: [4222],
    jaeger: [4317, 4318, 16686],
  };
  const published: Record<string, number[]> = {};
  for (const [service, ports] of Object.entries(services)) {
    published[service] = [];
    for (const port of ports.filter((p) => p !== 7243)) {
      const at = await docker("compose", "port", service, String(port));
      published[service].push(Number(at.split(":").pop()));
    }
  }

  const checks: Check[] = [];
  const tcp = (from: Peer, host: string, port: number, expect: boolean, what = `${host}:${port}`) =>
    checks.push({ from, probe: { kind: "tcp", host, port }, expect, what: `${from} -> ${what}` });
  // Every way to a service: its name, each of its addresses, and its published ports.
  const ways = (service: string) => [
    ...[service, ...ips(service)].flatMap((host) => (services[service] ?? []).map((port) => ({ host, port }))),
    ...["host.docker.internal", hostIp].flatMap((host) => (published[service] ?? []).map((port) => ({ host, port }))),
  ];
  const closed = (from: Peer, ...targets: string[]) => {
    for (const { host, port } of targets.flatMap(ways)) tcp(from, host, port, false);
  };

  // Allowed paths, which also prove that a probe can succeed.
  for (const [service, port] of [
    ["postgres", 5432],
    ["nats", 4222],
    ["jaeger", 4318],
  ] as const) {
    tcp("api", service, port, true);
  }
  tcp("runner", "temporal", 7233, true);
  tcp("runner", "jaeger", 4318, true);

  // Internal-only services reach neither Temporal nor anything off their networks.
  for (const from of ["api", "supervisor", "migrate"] as const) {
    closed(from, "temporal", "temporal-ui");
    tcp(from, "host.docker.internal", loopback, false);
    tcp(from, hostIp, loopback, false);
    tcp(from, hostIp, gateway, false);
    checks.push({
      from,
      probe: { kind: "resolve", host: "example.com" },
      expect: "",
      what: `${from} resolves an upstream name`,
    });
  }

  // A sandbox reaches no service, host, other run or upstream name.
  closed("sandbox", ...Object.keys(services));
  for (const host of ["host.docker.internal", hostIp]) {
    for (const port of new Set([loopback, gateway])) tcp("sandbox", host, port, false);
  }
  const [otherIp = ""] = ips("other");
  tcp("other", otherIp, 9000, true);
  tcp("sandbox", otherIp, 9000, false, "another run's sandbox");
  for (const host of ["postgres", "temporal", scoped("other"), "example.com"]) {
    checks.push({ from: "sandbox", probe: { kind: "resolve", host }, expect: "", what: `sandbox resolves ${host}` });
  }

  // Nothing outside an isolated network reaches an address on it.
  const sealed = [
    [addresses.postgres?.[`${project}_temporal-db`], 5432],
    [addresses.temporal?.[`${project}_temporal-db`], 7233],
  ] as const;
  for (const [ip, port] of sealed) {
    if (!ip) throw new Error("no address on temporal-db to probe");
    for (const from of Object.keys(peers) as Peer[]) tcp(from, ip, port, false, `isolated ${ip}:${port}`);
  }

  // The host's model server: OrbStack reaches loopback, Linux only the gateway.
  for (const from of ["runner", "worker"] as const) {
    tcp(from, "host.docker.internal", loopback, orbstack, "a host listener on loopback");
    tcp(from, "host.docker.internal", gateway, true, "the host model address");
  }

  // The sandbox's one way out.
  for (const [what, held, target, status] of [
    ["an allowed destination", token, model, "200"],
    ["with a wrong token", "wrong", model, "407"],
    ["for a revoked run", revoked, model, "403"],
    ["to a forbidden destination", token, "temporal:7233", "403"],
  ] as const) {
    checks.push({
      from: "sandbox",
      probe: { kind: "tunnel", proxy: scoped("proxy"), token: held, target },
      expect: status,
      what: `sandbox CONNECT ${what}`,
    });
  }

  // Where a socket is reachable, the server still wants a login.
  for (const kind of ["postgres", "nats"] as const) {
    checks.push({
      from: "worker",
      probe: { kind, host: kind },
      expect: true,
      what: `${kind} refuses a session without a login`,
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
    ways(to).map(({ host, port }) => ({ from, to, probe: { kind: "tcp", host, port } as const })),
  );

  const [ruled, crossed] = await Promise.all([answers(checks), answers(crossings)]);
  for (const { check, got } of ruled) {
    if (got !== check.expect) {
      failures.push(`${check.what}: expected ${JSON.stringify(check.expect)}, got ${JSON.stringify(got)}`);
    }
  }
  for (const [ip, port] of sealed) {
    const socket = open({ host: ip ?? "", port });
    const reached = await new Promise<boolean>((resolve) => {
      socket.setTimeout(1500, () => resolve(false));
      socket.on("connect", () => resolve(true)).on("error", () => resolve(false));
    });
    socket.destroy();
    if (reached) failures.push(`host -> isolated ${ip}:${port}: expected closed`);
  }
  const reachable = new Set<string>();
  for (const { check, got } of crossed) {
    if (got !== true) continue;
    if (orbstack) reachable.add(`${check.from} -> ${check.to}`);
    else failures.push(`${check.from} -> ${check.to} at ${check.probe.host}:${check.probe.port}: expected closed`);
  }

  if (failures.length) return;
  const [upstream] = (await ask("runner", [{ kind: "resolve", host: "example.com" }])) as [string];
  console.log(`ok    networks: access rules hold on ${engine}; host model at host.docker.internal`);
  if (reachable.size) console.log(`      OrbStack also opens (accepted): ${[...reachable].sort().join(", ")}`);
  if (!upstream) console.log("      offline: the refused upstream lookups had no successful control");
}

try {
  await matrix();
} catch (error) {
  // A failed command repeats its arguments, so only Docker's own message is shown.
  const { stderr, message } = error as { stderr?: string; message: string };
  failures.push(stderr?.trim() || (stderr === undefined ? message : "a docker command failed"));
} finally {
  await cleanup();
}
for (const failure of failures) console.error(`FAIL  networks: ${failure}`);
process.exitCode = interrupted ? 130 : failures.length ? 1 : 0;
