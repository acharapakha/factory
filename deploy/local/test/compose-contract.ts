// Strict contract checks for rendered Docker Compose JSON (`docker compose config --format json`)
// of deploy/local/compose.yaml. Uses only Node built-in modules so it runs in CI jobs without
// restoring node_modules.

import assert from "node:assert/strict";

export interface RenderedPort {
  readonly host_ip?: string;
  readonly target: number | string;
  readonly published?: number | string;
  readonly protocol?: string;
}

export interface RenderedVolumeMount {
  readonly type?: string;
  readonly source?: string;
  readonly target?: string;
  readonly read_only?: boolean;
}

export interface RenderedService {
  readonly image?: string;
  readonly security_opt?: readonly string[];
  readonly cap_drop?: readonly string[];
  readonly network_mode?: string;
  readonly networks?: Readonly<Record<string, unknown>> | readonly string[];
  readonly ports?: readonly RenderedPort[];
  readonly volumes?: readonly (RenderedVolumeMount | string)[];
  readonly tmpfs?: readonly string[];
}

export interface RenderedNetwork {
  readonly name?: string;
  readonly driver?: string;
  readonly internal?: boolean;
  readonly enable_ipv6?: boolean;
  readonly driver_opts?: Readonly<Record<string, string>>;
}

export interface RenderedCompose {
  readonly name?: string;
  readonly services?: Readonly<Record<string, RenderedService>>;
  readonly networks?: Readonly<Record<string, RenderedNetwork>>;
  readonly volumes?: Readonly<Record<string, { readonly name?: string } | null>>;
}

export interface ValidateComposeOptions {
  readonly expectedProject?: string;
  readonly expectedPublishedPorts?: Readonly<Record<string, string>>;
  readonly extraOverlayServices?: readonly string[];
}

const IMAGE_PIN_RE = /^[a-z0-9./_-]+:[A-Za-z0-9._-]+@sha256:[0-9a-f]{64}$/;

const EXPECTED_BACKING_NETWORKS: Readonly<
  Record<
    string,
    {
      readonly internal: boolean;
      readonly isolated: boolean;
    }
  >
> = {
  data: { internal: true, isolated: false },
  "temporal-db": { internal: true, isolated: true },
  orchestration: { internal: true, isolated: false },
  telemetry: { internal: true, isolated: false },
  "pub-postgres": { internal: false, isolated: false },
  "pub-temporal": { internal: false, isolated: false },
  "pub-temporal-ui": { internal: false, isolated: false },
  "pub-nats": { internal: false, isolated: false },
  "pub-jaeger": { internal: false, isolated: false },
};

const EXPECTED_SERVICE_TOPOLOGY: Readonly<
  Record<
    string,
    {
      readonly networkMode?: string;
      readonly networks: readonly string[];
      readonly capDropAll: boolean;
      readonly targetPorts: readonly number[];
    }
  >
> = {
  postgres: {
    networks: ["data", "temporal-db", "pub-postgres"],
    capDropAll: false,
    targetPorts: [5432],
  },
  "postgres-bootstrap": {
    networks: ["data"],
    capDropAll: true,
    targetPorts: [],
  },
  "temporal-schema": {
    networks: ["temporal-db"],
    capDropAll: true,
    targetPorts: [],
  },
  temporal: {
    networks: ["temporal-db", "orchestration", "pub-temporal"],
    capDropAll: true,
    targetPorts: [7233],
  },
  "temporal-namespace": {
    networks: ["orchestration"],
    capDropAll: true,
    targetPorts: [],
  },
  "temporal-ui": {
    networks: ["orchestration", "pub-temporal-ui"],
    capDropAll: true,
    targetPorts: [8080],
  },
  "nats-bootstrap": {
    networkMode: "none",
    networks: [],
    capDropAll: true,
    targetPorts: [],
  },
  nats: {
    networks: ["data", "pub-nats"],
    capDropAll: true,
    targetPorts: [4222],
  },
  jaeger: {
    networks: ["telemetry", "pub-jaeger"],
    capDropAll: true,
    targetPorts: [4317, 4318, 16686],
  },
  "trace-gate": {
    networkMode: "service:jaeger",
    networks: [],
    capDropAll: true,
    targetPorts: [],
  },
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readStringArray(value: unknown, label: string): readonly string[] | undefined {
  if (value === undefined) return undefined;
  assert.ok(Array.isArray(value), `${label} must be an array`);
  return value.map((item) => {
    assert.equal(typeof item, "string", `${label} entry must be a string`);
    return String(item);
  });
}

function parsePort(raw: unknown, label: string): RenderedPort {
  assert.ok(isObject(raw), `${label} port entry must be an object`);
  const target = raw.target;
  assert.ok(typeof target === "number" || typeof target === "string", `${label} port target must be number or string`);
  const hostIp = raw.host_ip;
  const published = raw.published;
  const protocol = raw.protocol;
  return {
    target,
    ...(typeof hostIp === "string" ? { host_ip: hostIp } : {}),
    ...(typeof published === "number" || typeof published === "string" ? { published } : {}),
    ...(typeof protocol === "string" ? { protocol } : {}),
  };
}

function parseVolume(raw: unknown, label: string): RenderedVolumeMount | string {
  if (typeof raw === "string") return raw;
  assert.ok(isObject(raw), `${label} volume entry must be an object or string`);
  return {
    ...(typeof raw.type === "string" ? { type: raw.type } : {}),
    ...(typeof raw.source === "string" ? { source: raw.source } : {}),
    ...(typeof raw.target === "string" ? { target: raw.target } : {}),
    ...(typeof raw.read_only === "boolean" ? { read_only: raw.read_only } : {}),
  };
}

export function parseRenderedCompose(rawJson: string): RenderedCompose {
  const parsed: unknown = JSON.parse(rawJson);
  assert.ok(isObject(parsed), "rendered Compose config must be a JSON object");

  const services: Record<string, RenderedService> = {};
  if (parsed.services !== undefined) {
    assert.ok(isObject(parsed.services), "services must be an object");
    for (const [name, rawSvc] of Object.entries(parsed.services)) {
      assert.ok(isObject(rawSvc), `service '${name}' must be an object`);
      const securityOpt = readStringArray(rawSvc.security_opt, `${name}.security_opt`);
      const capDrop = readStringArray(rawSvc.cap_drop, `${name}.cap_drop`);
      const tmpfs = readStringArray(rawSvc.tmpfs, `${name}.tmpfs`);
      let networks: RenderedService["networks"];
      if (Array.isArray(rawSvc.networks)) {
        networks = readStringArray(rawSvc.networks, `${name}.networks`);
      } else if (isObject(rawSvc.networks)) {
        networks = { ...rawSvc.networks };
      }
      const ports = Array.isArray(rawSvc.ports) ? rawSvc.ports.map((entry) => parsePort(entry, name)) : undefined;
      const volumes = Array.isArray(rawSvc.volumes)
        ? rawSvc.volumes.map((entry) => parseVolume(entry, name))
        : undefined;
      services[name] = {
        ...(typeof rawSvc.image === "string" ? { image: rawSvc.image } : {}),
        ...(securityOpt !== undefined ? { security_opt: securityOpt } : {}),
        ...(capDrop !== undefined ? { cap_drop: capDrop } : {}),
        ...(typeof rawSvc.network_mode === "string" ? { network_mode: rawSvc.network_mode } : {}),
        ...(networks !== undefined ? { networks } : {}),
        ...(ports !== undefined ? { ports } : {}),
        ...(volumes !== undefined ? { volumes } : {}),
        ...(tmpfs !== undefined ? { tmpfs } : {}),
      };
    }
  }

  const networks: Record<string, RenderedNetwork> = {};
  if (parsed.networks !== undefined) {
    assert.ok(isObject(parsed.networks), "networks must be an object");
    for (const [name, rawNet] of Object.entries(parsed.networks)) {
      const netObj = rawNet === null ? {} : rawNet;
      assert.ok(isObject(netObj), `network '${name}' must be an object`);
      let driverOpts: Record<string, string> | undefined;
      if (netObj.driver_opts !== undefined) {
        assert.ok(isObject(netObj.driver_opts), `network '${name}' driver_opts must be an object`);
        driverOpts = {};
        for (const [k, v] of Object.entries(netObj.driver_opts)) {
          driverOpts[k] = String(v);
        }
      }
      networks[name] = {
        ...(typeof netObj.name === "string" ? { name: netObj.name } : {}),
        ...(typeof netObj.driver === "string" ? { driver: netObj.driver } : {}),
        ...(typeof netObj.internal === "boolean" ? { internal: netObj.internal } : {}),
        ...(typeof netObj.enable_ipv6 === "boolean" ? { enable_ipv6: netObj.enable_ipv6 } : {}),
        ...(driverOpts !== undefined ? { driver_opts: driverOpts } : {}),
      };
    }
  }

  return {
    ...(typeof parsed.name === "string" ? { name: parsed.name } : {}),
    services,
    networks,
  };
}

function serviceNetworkList(networks: RenderedService["networks"]): string[] {
  if (networks === undefined) return [];
  if (Array.isArray(networks)) {
    return networks.map((entry) => String(entry)).sort();
  }
  return Object.keys(networks).sort();
}

export function validateRenderedCompose(doc: RenderedCompose, options: ValidateComposeOptions = {}): void {
  if (options.expectedProject !== undefined) {
    assert.equal(doc.name, options.expectedProject, `expected Compose project name '${options.expectedProject}'`);
  }

  const networks = doc.networks;
  assert.ok(networks !== undefined, "Compose config must declare networks");
  const actualNetworkNames = Object.keys(networks).sort();
  const expectedNetworkNames = Object.keys(EXPECTED_BACKING_NETWORKS).sort();
  assert.equal(
    networks.egress,
    undefined,
    "egress must remain an application overlay network label and not appear in the backing Compose file",
  );
  assert.equal(
    networks.control,
    undefined,
    "control has no backing services and belongs only to the application overlay",
  );
  assert.deepEqual(actualNetworkNames, expectedNetworkNames, "unexpected top-level network set");

  for (const [netKey, expected] of Object.entries(EXPECTED_BACKING_NETWORKS)) {
    const net: RenderedNetwork | undefined = networks[netKey];
    assert.ok(net !== undefined, `missing network '${netKey}'`);
    assert.equal(net.driver ?? "bridge", "bridge", `network '${netKey}' must use bridge driver`);
    assert.notEqual(net.enable_ipv6, true, `network '${netKey}' must keep IPv6 disabled`);
    assert.equal(Boolean(net.internal), expected.internal, `network '${netKey}' internal mode mismatch`);
    if (options.expectedProject !== undefined && net.name !== undefined) {
      assert.equal(net.name, `${options.expectedProject}_${netKey}`, `network '${netKey}' project-scoped name`);
    }
    const opts: Readonly<Record<string, string>> = net.driver_opts ?? {};
    if (expected.isolated) {
      assert.equal(
        opts["com.docker.network.bridge.gateway_mode_ipv4"],
        "isolated",
        `network '${netKey}' must isolate IPv4 gateway`,
      );
      assert.equal(
        opts["com.docker.network.bridge.gateway_mode_ipv6"],
        "isolated",
        `network '${netKey}' must isolate IPv6 gateway`,
      );
    } else {
      assert.equal(
        opts["com.docker.network.bridge.gateway_mode_ipv4"],
        undefined,
        `non-isolated network '${netKey}' must not set isolated IPv4 gateway`,
      );
    }
  }

  const services = doc.services;
  assert.ok(services !== undefined, "Compose config must declare services");
  const allowedExtras = new Set(options.extraOverlayServices ?? []);
  const expectedBackingServices = Object.keys(EXPECTED_SERVICE_TOPOLOGY).sort();
  const actualBackingServices = Object.keys(services)
    .filter((name) => !allowedExtras.has(name))
    .sort();
  assert.deepEqual(actualBackingServices, expectedBackingServices, "unexpected backing service set");

  const publisherMembers = new Map<string, string[]>();

  for (const [svcName, svc] of Object.entries(services)) {
    assert.ok(
      typeof svc.image === "string" && IMAGE_PIN_RE.test(svc.image),
      `service '${svcName}' must pin image by tag and sha256 digest (got '${String(svc.image)}')`,
    );
    assert.ok(
      Array.isArray(svc.security_opt) && svc.security_opt.includes("no-new-privileges:true"),
      `service '${svcName}' must set no-new-privileges:true`,
    );

    const spec = EXPECTED_SERVICE_TOPOLOGY[svcName];
    const mustDropAll = spec ? spec.capDropAll : true;
    if (mustDropAll) {
      assert.ok(
        Array.isArray(svc.cap_drop) && svc.cap_drop.includes("ALL"),
        `service '${svcName}' must set cap_drop: [ALL]`,
      );
    } else {
      assert.equal(svc.cap_drop, undefined, `service '${svcName}' must not drop capabilities needed on boot`);
    }

    const ports: readonly RenderedPort[] = svc.ports ?? [];
    for (const port of ports) {
      assert.equal(
        port.host_ip,
        "127.0.0.1",
        `service '${svcName}' port ${String(port.target)} must bind 127.0.0.1 only`,
      );
    }

    for (const netName of serviceNetworkList(svc.networks)) {
      if (netName.startsWith("pub-")) {
        const list = publisherMembers.get(netName) ?? [];
        list.push(svcName);
        publisherMembers.set(netName, list);
      }
    }

    if (spec === undefined) continue;

    assert.equal(
      svc.network_mode,
      spec.networkMode,
      `service '${svcName}' network_mode mismatch (expected ${String(spec.networkMode)})`,
    );
    assert.deepEqual(
      serviceNetworkList(svc.networks),
      [...spec.networks].sort(),
      `service '${svcName}' network memberships mismatch`,
    );

    const actualTargets = ports.map((p: RenderedPort) => Number(p.target)).sort((a: number, b: number) => a - b);
    assert.deepEqual(
      actualTargets,
      [...spec.targetPorts].sort((a, b) => a - b),
      `service '${svcName}' published container ports mismatch`,
    );

    if (options.expectedPublishedPorts !== undefined) {
      const expectedMap: Readonly<Record<string, string>> = options.expectedPublishedPorts;
      for (const port of ports) {
        const key = `${svcName}:${String(port.target)}`;
        const want: string | undefined = expectedMap[key];
        if (want !== undefined) {
          assert.equal(String(port.published), want, `expected published port ${want} for ${key}`);
        }
      }
    }
  }

  for (const pubNet of Object.keys(EXPECTED_BACKING_NETWORKS).filter((k) => k.startsWith("pub-"))) {
    const members = publisherMembers.get(pubNet) ?? [];
    assert.equal(
      members.length,
      1,
      `publishing bridge '${pubNet}' must have exactly 1 member, got [${members.join(", ")}]`,
    );
  }

  const natsVolumes = services.nats?.volumes ?? [];
  const natsTargets: string[] = [];
  for (const vol of natsVolumes) {
    if (typeof vol === "string") {
      assert.ok(!vol.includes("nats-provisioning"), "nats broker must not mount nats-provisioning");
      const parts = vol.split(":");
      const dst = parts[1];
      if (dst !== undefined) natsTargets.push(dst);
    } else {
      assert.notEqual(vol.source, "nats-provisioning", "nats broker must not mount nats-provisioning");
      if (vol.target === "/resolver" || vol.target === "/etc/nats/nats.conf") {
        assert.equal(vol.read_only, true, `nats mount ${vol.target} must be read-only`);
      }
      if (vol.target !== undefined) natsTargets.push(vol.target);
    }
  }
  assert.deepEqual(natsTargets.sort(), ["/data", "/etc/nats/nats.conf", "/resolver"]);
}
