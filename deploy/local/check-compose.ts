// The isolation, hardening and limit rules a rendered stack must keep. check.sh pipes
// `docker compose config --format json` into it; the tests import it. The input holds
// passwords, so a failure prints only its own sentence, never the values it read.
import assert from "node:assert/strict";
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

const same = (actual: string[], expected: string[], reason: string) =>
  assert.equal(actual.sort().join(), [...expected].sort().join(), reason);

export function checkCompose(doc: RenderedCompose) {
  same(Object.keys(doc.services), Object.keys(memberships), "services differ from the ones this check knows");
  same(Object.keys(doc.networks), [...new Set(Object.values(memberships).flat())], "networks differ");
  for (const [key, network] of Object.entries(doc.networks)) {
    assert.equal(network.name, `${doc.name}_${key}`, `${key}: not scoped to the project`);
    assert.equal(network.driver, "bridge", `${key}: not a bridge`);
    assert.equal(network.internal ?? false, !key.startsWith("pub-"), `${key}: wrong internal mode`);
    assert.equal(network.enable_ipv6, false, `${key}: IPv6 is on`);
    for (const ip of ["ipv4", "ipv6"]) {
      const mode = network.driver_opts?.[`com.docker.network.bridge.gateway_mode_${ip}`];
      assert.equal(mode, key === "temporal-db" ? "isolated" : undefined, `${key}: wrong ${ip} gateway mode`);
    }
  }

  for (const [key, service] of Object.entries(doc.services)) {
    same(Object.keys(service.networks ?? {}), memberships[key] ?? [], `${key}: wrong networks`);
    assert.equal(service.network_mode, modes[key], `${key}: wrong network mode`);
    assert.match(service.image, /:[\w.-]+@sha256:[0-9a-f]{64}$/, `${key}: image is not pinned by tag and digest`);
    assert.ok(service.security_opt?.includes("no-new-privileges:true"), `${key}: may gain privileges`);
    assert.equal(service.cap_drop?.join(), key === "postgres" ? undefined : "ALL", `${key}: wrong capabilities`);
    const ports = service.ports ?? [];
    for (const port of ports) assert.equal(port.host_ip, "127.0.0.1", `${key}: must publish on 127.0.0.1`);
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
    "nats: unexpected mounts",
  );
  for (const mount of mounts) {
    assert.notEqual(mount.source, "nats-provisioning", "nats: mounts the provisioning volume");
    if (mount.target !== "/data") assert.equal(mount.read_only, true, `nats: ${mount.target} is writable`);
  }

  // Traces live in bounded memory, and only the admission gate takes them in.
  const jaeger = doc.services.jaeger;
  assert.equal(jaeger?.tmpfs?.join(), "/tmp:size=1g", "jaeger: trace storage must be a 1 GiB tmpfs");
  assert.equal(jaeger?.environment?.JAEGER_LISTEN_HOST, "127.0.0.1", "jaeger: receivers must listen on loopback");
  assert.ok(
    doc.services["trace-gate"]?.volumes?.some((m) => m.target === "/state"),
    "trace-gate: its budget must survive a restart",
  );
}

if (import.meta.main) {
  try {
    checkCompose(JSON.parse(readFileSync(0, "utf8")) as RenderedCompose);
  } catch (error) {
    console.error(error instanceof assert.AssertionError ? error.message : "could not read the rendered config");
    process.exitCode = 1;
  }
}
