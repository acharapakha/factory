import type { RenderedCompose } from "../check-compose.ts";

// Values at the Compose JSON boundary. Nothing here needs a Docker daemon.
export function compose(): RenderedCompose {
  const doc: RenderedCompose = { name: "test", networks: {}, services: {} };
  function service(
    key: string,
    networks: string[],
    ports: number[] = [],
    extra: Partial<RenderedCompose["services"][string]> = {},
  ) {
    for (const network of networks)
      doc.networks[network] = {
        name: `test_${network}`,
        driver: "bridge",
        internal: !network.startsWith("pub-"),
        enable_ipv6: false,
        ...(network === "temporal-db" && {
          driver_opts: {
            "com.docker.network.bridge.gateway_mode_ipv4": "isolated",
            "com.docker.network.bridge.gateway_mode_ipv6": "isolated",
          },
        }),
      };
    doc.services[key] = {
      image: `service:1@sha256:${"a".repeat(64)}`,
      security_opt: ["no-new-privileges:true"],
      ...(key !== "postgres" && { cap_drop: ["ALL"] }),
      networks: Object.fromEntries(networks.map((n) => [n, {}])),
      ports: ports.map((target) => ({ target, published: String(target), host_ip: "127.0.0.1" })),
      ...(ports.length && { healthcheck: {} }),
      ...extra,
    };
  }
  service("postgres", ["data", "pub-postgres", "temporal-db"], [5432], { environment: { POSTGRES_DB: "test" } });
  service("postgres-bootstrap", ["data"], [], {
    environment: { FACTORY_MIGRATOR_PASSWORD: "test-migrator", FACTORY_APP_PASSWORD: "test-app" },
  });
  service("temporal-schema", ["temporal-db"]);
  service("temporal", ["orchestration", "pub-temporal", "temporal-db"], [7233], {
    environment: { TEMPORAL_BROADCAST_ADDRESS: "127.0.0.1" },
  });
  service("temporal-namespace", ["orchestration"]);
  service("temporal-ui", ["orchestration", "pub-temporal-ui"], [8080]);
  service("nats-bootstrap", [], [], { network_mode: "none" });
  service("nats", ["data", "pub-nats"], [4222], {
    volumes: ["/data", "/etc/nats/nats.conf", "/resolver"].map((target) => ({
      target,
      source: "storage",
      read_only: target !== "/data",
    })),
  });
  service("jaeger", ["pub-jaeger", "telemetry"], [4317, 4318, 16686], {
    environment: { JAEGER_LISTEN_HOST: "127.0.0.1" },
    tmpfs: ["/tmp:size=1g"],
  });
  service("trace-gate", [], [], { network_mode: "service:jaeger", volumes: [{ source: "budget", target: "/state" }] });
  return doc;
}
