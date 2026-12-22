import { randomUUID } from "node:crypto";
import type { ContainerRuntimeHealth } from "@acharapakha/factory-ports/container-runtime";
import { type Client, type DockerEngineOptions, fail, hostFiles, io, type Outcome, ok, record } from "./transport.ts";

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

type Probed = "networks" | "containers";
const probeName = /^\/?factory-probe-[a-f0-9-]{36}$/;
// Far longer than all the deadlines of one probe together.
const staleMs = 5 * 60_000;
const probeLabels = ({ instanceId = "default", now = Date.now }: DockerEngineOptions) => ({
  "factory.probe": instanceId,
  "factory.created_at_ms": String(now()),
});

/** Remove a probe by the random name it was given, which no other object can have. */
const removeProbe = ({ call }: Client, type: Probed, name: string) =>
  type === "networks"
    ? call("removeNetwork", name, "DELETE", `/networks/${name}`)
    : call("remove", name, "DELETE", `/containers/${name}?force=1&v=1`);

/** Remove the probes that a crash of this instance left behind. */
async function sweep(client: Client, options: DockerEngineOptions): Promise<Outcome<void>> {
  const { "factory.probe": owner, "factory.created_at_ms": now } = probeLabels(options);
  const query = `filters=${encodeURIComponent(JSON.stringify({ label: [`factory.probe=${owner}`] }))}`;
  for (const type of ["networks", "containers"] as const) {
    const found =
      type === "networks"
        ? await client.call("listNetworks", "", "GET", `/networks?${query}`)
        : await client.call("listContainers", "", "GET", `/containers/json?all=true&${query}`);
    if (!found.ok) return found;
    if (!Array.isArray(found.value)) return io("invalid Docker list");
    for (const item of found.value) {
      if (!record(item) || !record(item.Labels) || item.Labels["factory.probe"] !== owner) continue;
      const name = Array.isArray(item.Names) ? item.Names[0] : item.Name;
      const age = Number(now) - Number(item.Labels["factory.created_at_ms"] ?? Number.NaN);
      if (typeof name !== "string" || !probeName.test(name) || !(age > staleMs)) continue;
      const removed = await removeProbe(client, type, name.replace("/", ""));
      if (!removed.ok && removed.error.kind !== "not_found") return removed;
    }
  }
  return ok(undefined);
}

/** Create a probe, look at it and remove it, also when the daemon's reply to any step was lost. */
async function withProbe(
  client: Client,
  type: Probed,
  create: (name: string) => Promise<Outcome<unknown>>,
  look: (name: string) => Promise<Outcome<unknown>>,
): Promise<Outcome<unknown>> {
  const name = `factory-probe-${randomUUID()}`;
  const created = await create(name);
  if (!created.ok && !["io", "unavailable", "timeout"].includes(created.error.kind)) return created;
  const seen = created.ok ? await look(name) : created;
  const removed = await removeProbe(client, type, name);
  // A lost create may never have happened.
  return removed.ok || (!created.ok && removed.error.kind === "not_found") ? seen : removed;
}

async function gateway(client: Client, options: DockerEngineOptions): Promise<Outcome<void>> {
  const { call } = client;
  const seen = await withProbe(
    client,
    "networks",
    (name) =>
      call("createNetwork", name, "POST", "/networks/create", {
        Name: name,
        Driver: "bridge",
        Internal: true,
        Options: isolatedModes,
        Labels: probeLabels(options),
      }),
    (name) => call("inspectNetwork", name, "GET", `/networks/${name}`),
  );
  if (!seen.ok) return seen;
  return isolated(seen.value)
    ? ok(undefined)
    : fail({ kind: "unsupported", capability: "isolatedGateway", reason: "bridge isolation could not be verified" });
}

const profile = "sandbox-agy";
const folder = "/sys/kernel/security/apparmor/policy/profiles";

async function probe(client: Client, options: DockerEngineOptions): Promise<Outcome<string[]>> {
  const { call } = client;
  const { probeImageId: image } = options;
  if (typeof image !== "string" || !/^sha256:[a-f0-9]{64}$/.test(image))
    return io("AppArmor probe requires a trusted local image ID");
  const seen = await withProbe(
    client,
    "containers",
    (name) =>
      call("createContainer", image, "POST", `/containers/create?name=${name}`, {
        Image: image,
        Entrypoint: ["/bin/true"],
        Cmd: [],
        User: "10001:10001",
        Labels: probeLabels(options),
        HostConfig: {
          NetworkMode: "none",
          ReadonlyRootfs: true,
          CapDrop: ["ALL"],
          SecurityOpt: [`apparmor=${profile}`],
          LogConfig: { Type: "none" },
        },
      }),
    async (name) => {
      const started = await call("startProbe", name, "POST", `/containers/${name}/start`);
      return started.ok ? call("inspectContainer", name, "GET", `/containers/${name}/json`) : started;
    },
  );
  if (!seen.ok) return seen.error.kind === "start_failed" ? ok([]) : seen;
  if (!record(seen.value) || typeof seen.value.AppArmorProfile !== "string") return io("invalid AppArmor readback");
  return ok(seen.value.AppArmorProfile === profile ? [profile] : []);
}

type Armor = Pick<
  Extract<ContainerRuntimeHealth, { status: "ok" }>["security"],
  "appArmorProfilesLoaded" | "appArmorSource"
>;
async function profiles(client: Client, options: DockerEngineOptions, enabled: boolean): Promise<Outcome<Armor>> {
  if (!enabled) return ok({ appArmorSource: "absent", appArmorProfilesLoaded: [] });
  const files = options.fs ?? hostFiles;
  try {
    const names: string[] = [];
    for (const entry of await files.readdir(folder)) {
      const path = `${folder}/${entry}`;
      if ((await files.readFile(`${path}/mode`)).trim() === "enforce")
        names.push((await files.readFile(`${path}/name`)).trim());
    }
    return ok({ appArmorSource: "policy_folder", appArmorProfilesLoaded: names.sort() });
  } catch {
    const test = await probe(client, options);
    if (!test.ok) return test;
    return ok({ appArmorSource: "probe_container", appArmorProfilesLoaded: test.value });
  }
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
    const key = JSON.stringify([ID, Version, ApiVersion]);
    if (key !== verified) {
      const swept = await sweep(client, options);
      if (!swept.ok) return swept;
      const result = await gateway(client, options);
      if (!result.ok) return result;
      verified = key;
    }
    const appArmor = has("apparmor");
    const armor = await profiles(client, options, appArmor);
    if (!armor.ok) return armor;
    return ok({
      status: "ok",
      engineVersion: Version,
      apiVersion: ApiVersion,
      security: {
        isolatedGateway: true,
        seccomp: has("seccomp"),
        appArmor,
        ...armor.value,
        cgroupVersion: CgroupVersion === "1" || CgroupVersion === "2" ? CgroupVersion : "unknown",
      },
    });
  };
}
