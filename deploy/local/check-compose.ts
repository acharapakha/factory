// The isolation, hardening and limit rules a rendered stack must keep. check.sh pipes
// `docker compose config --format json` into it; the tests import it. The input holds
// passwords, so a refusal is a sentence built from field names, never from a value.
import { readFileSync } from "node:fs";

interface Service {
  image: string;
  security_opt: string[];
  cap_drop?: string[];
  environment?: Record<string, string>;
  networks?: Record<string, unknown>;
  network_mode?: string;
  ports?: { host_ip?: string; target: number; published: string }[];
  tmpfs?: string[];
  volumes?: { source: string; target: string; read_only?: boolean }[];
}

interface Network {
  name: string;
  driver: string;
  internal?: boolean;
  enable_ipv6?: boolean;
  driver_opts?: Record<string, string>;
}

export type RenderedCompose = { name: string; services: Record<string, Service>; networks: Record<string, Network> };

const memberships: Record<string, string[]> = {
  postgres: ["data", "pub-postgres", "temporal-db"],
  "postgres-bootstrap": ["data"],
  "temporal-schema": ["temporal-db"],
  temporal: ["orchestration", "pub-temporal", "temporal-db"],
  "temporal-namespace": ["orchestration"],
  "temporal-ui": ["orchestration", "pub-temporal-ui"],
  "nats-bootstrap": [],
  nats: ["data", "pub-nats"],
  jaeger: ["pub-jaeger", "telemetry"],
  "trace-gate": [],
};
const modes: Record<string, string> = { "nats-bootstrap": "none", "trace-gate": "service:jaeger" };
// The container ports each service publishes; the host side is the operator's choice.
const published: Record<string, number[]> = {
  postgres: [5432],
  temporal: [7233],
  "temporal-ui": [8080],
  nats: [4222],
  jaeger: [4317, 4318, 16686],
};

// An assertion library would append the values it compared, so this throws its own error.
class Drift extends Error {}
function rule(holds: boolean, reason: string): asserts holds {
  if (!holds) throw new Drift(reason);
}
const same = (actual: string[], expected: string[], reason: string) =>
  rule(actual.sort().join() === [...expected].sort().join(), reason);

export function checkCompose(doc: RenderedCompose) {
  same(Object.keys(doc.services), Object.keys(memberships), "services differ from the ones this check knows");
  same(Object.keys(doc.networks), [...new Set(Object.values(memberships).flat())], "networks differ");
  for (const [key, network] of Object.entries(doc.networks)) {
    rule(network.name === `${doc.name}_${key}`, `${key}: name is not scoped to the project`);
    rule(network.driver === "bridge", `${key}: driver is not bridge`);
    rule((network.internal ?? false) === !key.startsWith("pub-"), `${key}: wrong internal mode`);
    rule(network.enable_ipv6 === false, `${key}: enable_ipv6 is on`);
    for (const ip of ["ipv4", "ipv6"]) {
      const mode = network.driver_opts?.[`com.docker.network.bridge.gateway_mode_${ip}`];
      rule(mode === (key === "temporal-db" ? "isolated" : undefined), `${key}: wrong gateway_mode_${ip}`);
    }
  }

  for (const [key, service] of Object.entries(doc.services)) {
    same(Object.keys(service.networks ?? {}), memberships[key] ?? [], `${key}: wrong networks`);
    rule(service.network_mode === modes[key], `${key}: wrong network_mode`);
    rule(/:[\w.-]+@sha256:[0-9a-f]{64}$/.test(service.image), `${key}: image is not pinned by tag and digest`);
    rule(service.security_opt?.includes("no-new-privileges:true"), `${key}: security_opt allows new privileges`);
    rule(service.cap_drop?.join() === (key === "postgres" ? undefined : "ALL"), `${key}: wrong cap_drop`);
    const ports = service.ports ?? [];
    for (const port of ports) rule(port.host_ip === "127.0.0.1", `${key}: ports must publish on 127.0.0.1`);
    same(
      ports.map((port) => String(port.target)),
      (published[key] ?? []).map(String),
      `${key}: wrong published ports`,
    );
  }

  // Only the offline bootstrap may read provisioning secrets.
  const mounts = doc.services.nats?.volumes ?? [];
  same(
    mounts.map((m) => m.target),
    ["/data", "/etc/nats/nats.conf", "/resolver"],
    "nats: volumes have unexpected targets",
  );
  for (const mount of mounts) {
    rule(mount.source !== "nats-provisioning", "nats: volumes include the provisioning volume");
    rule(mount.target === "/data" || mount.read_only === true, "nats: volumes besides /data must be read only");
  }

  // A server that starts soon after another one tries the address which that one stored. It must be its own.
  rule(
    doc.services.temporal?.environment?.TEMPORAL_BROADCAST_ADDRESS === "127.0.0.1",
    "temporal: TEMPORAL_BROADCAST_ADDRESS must be loopback",
  );

  // Traces live in bounded memory, and only the admission gate takes them in.
  const jaeger = doc.services.jaeger;
  rule(jaeger?.tmpfs?.join() === "/tmp:size=1g", "jaeger: tmpfs must hold traces in 1 GiB");
  rule(jaeger.environment?.JAEGER_LISTEN_HOST === "127.0.0.1", "jaeger: JAEGER_LISTEN_HOST must be loopback");
  rule(
    doc.services["trace-gate"]?.volumes?.some((m) => m.target === "/state") === true,
    "trace-gate: volumes must keep its budget over a restart",
  );
}

if (import.meta.main) {
  try {
    checkCompose(JSON.parse(readFileSync(0, "utf8")) as RenderedCompose);
  } catch (error) {
    console.error(error instanceof Drift ? error.message : "could not read the rendered config");
    process.exitCode = 1;
  }
}
