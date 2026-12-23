import { randomUUID } from "node:crypto";
import type { ContainerRuntimeHealth } from "@acharapakha/factory-ports/container-runtime";
import { isEngineId } from "./ownership.ts";
import { type Client, type DockerEngineOptions, fail, io, type Outcome, ok, record } from "./transport.ts";

export const isolatedModes = {
  "com.docker.network.bridge.gateway_mode_ipv4": "isolated",
  "com.docker.network.bridge.gateway_mode_ipv6": "isolated",
};

export function isolated(value: unknown): boolean {
  if (!record(value) || value.Internal !== true || !record(value.Options) || !record(value.IPAM)) return false;
  const { Options, IPAM } = value;
  return (
    Object.entries(isolatedModes).every(([key, mode]) => Options[key] === mode) &&
    Array.isArray(IPAM.Config) &&
    IPAM.Config.length > 0 &&
    IPAM.Config.every((entry: unknown) => record(entry) && !("Gateway" in entry))
  );
}

const probeName = /^factory-probe-[a-f0-9-]{36}$/;
// Far longer than all the deadlines of one probe together.
const staleMs = 5 * 60_000;
const probeLabels = ({ instanceId = "default", now = Date.now }: DockerEngineOptions) => ({
  "factory.probe": instanceId,
  "factory.created_at_ms": String(now()),
});

/** Recognize a probe of this instance. It is only ever removed by the ID found here, which cannot pass to another object. */
function identifyProbe(options: DockerEngineOptions, raw: unknown) {
  if (!record(raw) || !isEngineId(raw.Id)) return undefined;
  const { Labels: labels, Name: name } = raw;
  if (!record(labels) || typeof name !== "string" || !probeName.test(name)) return undefined;
  const { "factory.probe": owner, "factory.created_at_ms": created } = probeLabels(options);
  return labels["factory.probe"] === owner
    ? { id: raw.Id, name, ageMs: Number(created) - Number(labels["factory.created_at_ms"]) }
    : undefined;
}
const removeProbe = ({ call }: Client, id: string) => call("removeNetwork", id, "DELETE", `/networks/${id}`);

/** Remove the probes that a crash of this instance left behind. */
async function sweep(client: Client, options: DockerEngineOptions): Promise<Outcome<void>> {
  const label = [`factory.probe=${probeLabels(options)["factory.probe"]}`];
  const query = `filters=${encodeURIComponent(JSON.stringify({ label }))}`;
  const found = await client.call("listNetworks", "", "GET", `/networks?${query}`);
  if (!found.ok) return found;
  if (!Array.isArray(found.value)) return io("invalid Docker list");
  for (const item of found.value) {
    const stale = identifyProbe(options, item);
    // Checks can overlap, so another one may be removing it too. The next check tries again.
    if (stale && stale.ageMs > staleMs) await removeProbe(client, stale.id);
  }
  return ok(undefined);
}

/** Create an isolated network, look at it and remove it. One that cannot be recognized is left for a later sweep. */
async function gateway(client: Client, options: DockerEngineOptions): Promise<Outcome<void>> {
  const { call } = client;
  const name = `factory-probe-${randomUUID()}`;
  const reply = await call("createNetwork", name, "POST", "/networks/create", {
    Name: name,
    Driver: "bridge",
    Internal: true,
    Options: isolatedModes,
    Labels: probeLabels(options),
  });
  const created = !reply.ok || (record(reply.value) && isEngineId(reply.value.Id)) ? reply : io("invalid probe ID");
  if (!created.ok && !["io", "unavailable", "timeout"].includes(created.error.kind)) return created;
  const id = created.ok && record(created.value) ? String(created.value.Id) : undefined;
  // The daemon may have created it before the reply was lost, and then only its name is known.
  const seen = await call("inspectNetwork", id ?? name, "GET", `/networks/${id ?? name}`);
  if (!seen.ok) return created.ok ? seen : created;
  const probe = identifyProbe(options, seen.value);
  if (probe?.name !== name || (id && probe.id !== id)) return io("the probe reads back as another object");
  const removed = await removeProbe(client, probe.id);
  if (!removed.ok) return removed;
  if (!created.ok) return created;
  return isolated(seen.value)
    ? ok(undefined)
    : fail({ kind: "unsupported", capability: "isolatedGateway", reason: "bridge isolation could not be verified" });
}

/** Look up a security feature in the daemon's info, or nothing if the list cannot be trusted. */
export function securityOptions(info: Record<string, unknown>) {
  const { SecurityOptions } = info;
  if (
    !Array.isArray(SecurityOptions) ||
    !SecurityOptions.every((option: unknown) => typeof option === "string" && /^name=[\w.-]+(?:,|$)/.test(option))
  )
    return undefined;
  return (name: string) => SecurityOptions.some((option: string) => option.split(",")[0] === `name=${name}`);
}

export function healthCheck(options: DockerEngineOptions) {
  let verified: string | undefined;
  return async (client: Client): Promise<Outcome<ContainerRuntimeHealth>> => {
    const version = await client.call("version", "", "GET", "/version");
    if (!version.ok) return version;
    if (!record(version.value)) return io("invalid Docker version");
    const { Version, ApiVersion } = version.value;
    if (
      typeof Version !== "string" ||
      !/^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/.test(Version) ||
      Number(Version.split(".")[0]) < 28 ||
      typeof ApiVersion !== "string" ||
      !/^1\.\d+$/.test(ApiVersion) ||
      Number(ApiVersion.slice(2)) < 48
    )
      return io("Docker Engine 28.0.0 and API 1.48 or newer required");

    const info = await client.call("info", "", "GET", "/info");
    if (!info.ok) return info;
    if (!record(info.value)) return io("invalid Docker info");
    const { ID, CgroupVersion } = info.value;
    const has = securityOptions(info.value);
    if (typeof ID !== "string" || !ID.trim() || !has) return io("invalid Docker identity or security options");
    const swept = await sweep(client, options);
    if (!swept.ok) return swept;
    const key = JSON.stringify([ID, Version, ApiVersion]);
    if (key !== verified) {
      const result = await gateway(client, options);
      if (!result.ok) return result;
      verified = key;
    }
    return ok({
      status: "ok",
      engineVersion: Version,
      apiVersion: ApiVersion,
      security: {
        isolatedGateway: true,
        seccomp: has("seccomp"),
        appArmor: has("apparmor"),
        cgroupVersion: CgroupVersion === "1" || CgroupVersion === "2" ? CgroupVersion : "unknown",
      },
    });
  };
}
