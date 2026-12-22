import assert from "node:assert/strict";

interface Service {
  image: string;
  security_opt: string[];
  cap_drop?: string[];
  networks?: Record<string, unknown>;
  network_mode?: string;
  ports?: { host_ip?: string; target: number; published: string }[];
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
const ports = {
  "postgres:5432": "5432",
  "temporal:7233": "7233",
  "temporal-ui:8080": "8080",
  "nats:4222": "4222",
  "jaeger:4317": "4317",
  "jaeger:4318": "4318",
  "jaeger:16686": "16686",
};

export function checkCompose(doc: RenderedCompose, project: string, override: boolean) {
  assert.equal(doc.name, project);
  const expected: Record<string, string[]> = override ? { ...memberships, migrate: ["data"] } : memberships;
  const networks = new Set(Object.values(expected).flat());
  assert.deepEqual(new Set(Object.keys(doc.networks)), networks);
  for (const [key, network] of Object.entries(doc.networks)) {
    assert.equal(network.name, `${project}_${key}`);
    assert.equal(network.driver, "bridge");
    assert.equal(network.internal ?? false, !key.startsWith("pub-"), key);
    assert.equal(network.enable_ipv6, false, key);
    for (const ip of ["ipv4", "ipv6"]) {
      const mode = network.driver_opts?.[`com.docker.network.bridge.gateway_mode_${ip}`];
      assert.equal(mode, key === "temporal-db" ? "isolated" : undefined, key);
    }
  }

  assert.deepEqual(Object.keys(doc.services).sort(), Object.keys(expected).sort());
  const published: string[] = [];
  for (const [key, service] of Object.entries(doc.services)) {
    assert.deepEqual(Object.keys(service.networks ?? {}).sort(), expected[key], key);
    assert.equal(service.network_mode, modes[key], key);
    assert.match(service.image, /:[\w.-]+@sha256:[0-9a-f]{64}$/, key);
    assert.ok(service.security_opt.includes("no-new-privileges:true"), key);
    assert.deepEqual(service.cap_drop, key === "postgres" ? undefined : ["ALL"], key);
    for (const port of service.ports ?? []) {
      assert.equal(port.host_ip, "127.0.0.1", key);
      published.push(`${key}:${port.target}:${port.published}`);
    }
  }
  const wanted = override ? { ...ports, "postgres:5432": "15432" } : ports;
  assert.deepEqual(
    published.sort(),
    Object.entries(wanted)
      .map(([key, value]) => `${key}:${value}`)
      .sort(),
  );

  // Only the offline bootstrap may read provisioning secrets.
  const mounts = doc.services.nats?.volumes ?? [];
  assert.deepEqual(mounts.map((m) => m.target).sort(), ["/data", "/etc/nats/nats.conf", "/resolver"]);
  for (const mount of mounts) {
    assert.notEqual(mount.source, "nats-provisioning");
    if (mount.target !== "/data") assert.equal(mount.read_only, true, mount.target);
  }
}
