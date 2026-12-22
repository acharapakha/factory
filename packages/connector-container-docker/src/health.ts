import { randomUUID } from "node:crypto";
import type { ContainerRuntimeHealth } from "@acharapakha/factory-ports/container-runtime";
import { isEngineId } from "./ownership.ts";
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

/** Recognize a probe of this instance. It is only ever removed by the ID found here, which cannot pass to another object. */
function identifyProbe(options: DockerEngineOptions, raw: unknown) {
  if (!record(raw) || !isEngineId(raw.Id)) return undefined;
  const labels = record(raw.Config) ? raw.Config.Labels : raw.Labels;
  const name = Array.isArray(raw.Names) ? raw.Names[0] : raw.Name;
  if (!record(labels) || typeof name !== "string" || !probeName.test(name)) return undefined;
  const { "factory.probe": owner, "factory.created_at_ms": created } = probeLabels(options);
  return labels["factory.probe"] === owner
    ? { id: raw.Id, name: name.replace("/", ""), ageMs: Number(created) - Number(labels["factory.created_at_ms"]) }
    : undefined;
}
const inspectProbe = ({ call }: Client, type: Probed, ref: string) =>
  type === "networks"
    ? call("inspectNetwork", ref, "GET", `/networks/${ref}`)
    : call("inspectContainer", ref, "GET", `/containers/${ref}/json`);
const removeProbe = ({ call }: Client, type: Probed, id: string) =>
  type === "networks"
    ? call("removeNetwork", id, "DELETE", `/networks/${id}`)
    : call("remove", id, "DELETE", `/containers/${id}?force=1&v=1`);

/** Remove the probes that a crash of this instance left behind. */
async function sweep(client: Client, options: DockerEngineOptions): Promise<Outcome<void>> {
  const label = [`factory.probe=${probeLabels(options)["factory.probe"]}`];
  const query = `filters=${encodeURIComponent(JSON.stringify({ label }))}`;
  for (const type of ["networks", "containers"] as const) {
    const found =
      type === "networks"
        ? await client.call("listNetworks", "", "GET", `/networks?${query}`)
        : await client.call("listContainers", "", "GET", `/containers/json?all=true&${query}`);
    if (!found.ok) return found;
    if (!Array.isArray(found.value)) return io("invalid Docker list");
    for (const item of found.value) {
      const stale = identifyProbe(options, item);
      // Checks can overlap, so another one may be removing it too. The next check tries again.
      if (stale && stale.ageMs > staleMs) await removeProbe(client, type, stale.id);
    }
  }
  return ok(undefined);
}

/** Create a probe, look at it and remove it. One that cannot be recognized is left for a later sweep. */
async function withProbe(
  client: Client,
  options: DockerEngineOptions,
  type: Probed,
  create: (name: string) => Promise<Outcome<unknown>>,
  start: (id: string) => Promise<Outcome<unknown>> = async () => ok(undefined),
): Promise<Outcome<unknown>> {
  const name = `factory-probe-${randomUUID()}`;
  const reply = await create(name);
  const created = !reply.ok || (record(reply.value) && isEngineId(reply.value.Id)) ? reply : io("invalid probe ID");
  if (!created.ok && !["io", "unavailable", "timeout"].includes(created.error.kind)) return created;
  const id = created.ok && record(created.value) ? String(created.value.Id) : undefined;
  const started = id ? await start(id) : created;
  // The daemon may have created it before the reply was lost, and then only its name is known.
  const seen = await inspectProbe(client, type, id ?? name);
  if (!seen.ok) return id ? seen : created;
  const probe = identifyProbe(options, seen.value);
  if (probe?.name !== name || (id && probe.id !== id)) return io("the probe reads back as another object");
  const removed = await removeProbe(client, type, probe.id);
  if (!removed.ok) return removed;
  return started.ok ? seen : started;
}

async function gateway(client: Client, options: DockerEngineOptions): Promise<Outcome<void>> {
  const { call } = client;
  const seen = await withProbe(client, options, "networks", (name) =>
    call("createNetwork", name, "POST", "/networks/create", {
      Name: name,
      Driver: "bridge",
      Internal: true,
      Options: isolatedModes,
      Labels: probeLabels(options),
    }),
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
    options,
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
    (id) => call("startProbe", id, "POST", `/containers/${id}/start`),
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
    const swept = await sweep(client, options);
    if (!swept.ok) return swept;
    const key = JSON.stringify([ID, Version, ApiVersion]);
    if (key !== verified) {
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
