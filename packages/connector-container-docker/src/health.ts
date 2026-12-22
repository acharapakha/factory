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

async function createdId(
  result: Outcome<unknown>,
  removeByName: () => Promise<Outcome<unknown>>,
): Promise<Outcome<string>> {
  if (result.ok) {
    const { value } = result;
    if (record(value) && typeof value.Id === "string" && /^[a-f0-9]{64}$/.test(value.Id)) return ok(value.Id);
  } else if (result.error.kind !== "io" && result.error.kind !== "unavailable" && result.error.kind !== "timeout") {
    return result;
  }

  // The daemon may have committed the create before we lost its reply.
  const cleanup = await removeByName();
  if (!cleanup.ok && cleanup.error.kind !== "not_found") return cleanup;
  return result.ok ? io("invalid Docker probe ID") : result;
}

async function gateway({ call }: Client): Promise<Outcome<void>> {
  const name = `factory-probe-${randomUUID()}`;
  const created = await createdId(
    await call("createNetwork", name, "POST", "/networks/create", {
      Name: name,
      Driver: "bridge",
      Internal: true,
      Options: isolatedModes,
    }),
    () => call("removeNetwork", name, "DELETE", `/networks/${name}`),
  );
  if (!created.ok) return created;
  const id = created.value;
  const inspection = await call("inspectNetwork", id, "GET", `/networks/${id}`);
  const cleanup = await call("removeNetwork", id, "DELETE", `/networks/${id}`);
  if (!cleanup.ok) return cleanup;
  if (!inspection.ok) return inspection;
  if (!isolated(inspection.value))
    return fail({
      kind: "unsupported",
      capability: "isolatedGateway",
      reason: "bridge isolation could not be verified",
    });
  return ok(undefined);
}

const profile = "sandbox-agy";
const folder = "/sys/kernel/security/apparmor/policy/profiles";

async function probe({ call }: Client, image: string | undefined): Promise<Outcome<string[]>> {
  if (typeof image !== "string" || !/^sha256:[a-f0-9]{64}$/.test(image))
    return io("AppArmor probe requires a trusted local image ID");
  const name = `factory-probe-${randomUUID()}`;
  const created = await createdId(
    await call("createContainer", image, "POST", `/containers/create?name=${name}`, {
      Image: image,
      Entrypoint: ["/bin/true"],
      Cmd: [],
      User: "10001:10001",
      HostConfig: {
        NetworkMode: "none",
        ReadonlyRootfs: true,
        CapDrop: ["ALL"],
        SecurityOpt: [`apparmor=${profile}`],
        LogConfig: { Type: "none" },
      },
    }),
    () => call("remove", name, "DELETE", `/containers/${name}?force=1&v=1`),
  );
  if (!created.ok) return created;
  const id = created.value;
  const path = `/containers/${id}`;
  const started = await call("startProbe", id, "POST", `${path}/start`);
  const inspected = started.ok ? await call("inspectContainer", id, "GET", `${path}/json`) : started;
  const cleanup = await call("remove", id, "DELETE", `${path}?force=1&v=1`);
  if (!cleanup.ok) return cleanup;
  if (!inspected.ok) {
    if (inspected.error.kind === "start_failed") return ok([]);
    return inspected;
  }
  if (!record(inspected.value) || typeof inspected.value.AppArmorProfile !== "string")
    return io("invalid AppArmor readback");
  return ok(inspected.value.AppArmorProfile === profile ? [profile] : []);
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
    const test = await probe(client, options.probeImageId);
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
      const result = await gateway(client);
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
