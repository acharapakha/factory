import { isDeepStrictEqual } from "node:util";
import type { ContainerExit, ContainerInfo } from "@acharapakha/factory-ports/container-runtime";
import type { Identity, Raw } from "./ownership.ts";
import type { dockerProfile } from "./translate.ts";
import { io, type Outcome, ok, record } from "./transport.ts";

type Value<T> = Extract<T, { ok: true }> extends { value: infer V } ? V : never;
export type Translator = Value<ReturnType<typeof dockerProfile>>;
export type CreateBody =
  Value<Awaited<ReturnType<Translator["sandbox"]>>> | Value<Awaited<ReturnType<Translator["resource"]>>>;

export interface Observed extends ContainerInfo {
  /** False only when the daemon says the process is gone. */
  readonly running: boolean;
  readonly raw: Raw;
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Networks as the daemon lists them, keyed by name. The ID stays empty until the first start. */
export function attachedNetworks(raw: Raw): [name: string, network: Raw][] {
  const settings =
    record(raw.NetworkSettings) && record(raw.NetworkSettings.Networks) ? raw.NetworkSettings.Networks : {};
  return Object.entries(settings).filter((entry): entry is [string, Raw] => record(entry[1]));
}

export function observe({ id, name, labels, raw }: Identity & { readonly raw: Raw }): Outcome<Observed> {
  const { Image, State } = raw;
  if (
    typeof Image !== "string" ||
    !record(State) ||
    typeof State.Running !== "boolean" ||
    typeof State.OOMKilled !== "boolean" ||
    typeof State.Error !== "string" ||
    typeof State.ExitCode !== "number"
  )
    return io("invalid container inspection");
  const running = State.Running || State.Restarting === true;
  const state = running ? "running" : State.Status === "created" || State.Status === "exited" ? State.Status : "dead";
  const exit: ContainerExit = {
    exitCode: state === "exited" || state === "dead" ? State.ExitCode : null,
    oomKillSeen: State.OOMKilled,
    // The text can quote the request, so only its presence is reported.
    error: State.Error ? "the daemon reported an error" : null,
  };
  return ok({
    id,
    name,
    state,
    exit,
    running,
    imageId: Image,
    networkIps: Object.fromEntries(
      attachedNetworks(raw).flatMap(([, { NetworkID, IPAddress }]) =>
        typeof NetworkID === "string" && NetworkID && typeof IPAddress === "string" && IPAddress
          ? [[NetworkID, IPAddress]]
          : [],
      ),
    ),
    mounts: list(raw.Mounts).flatMap((m) =>
      record(m) ? [{ source: String(m.Source ?? ""), target: String(m.Destination), readOnly: m.RW !== true }] : [],
    ),
    labels,
    raw,
  });
}

// Settings a request never sends. Any value here came from somewhere else.
const unset = [
  "Binds",
  "VolumesFrom",
  "Devices",
  "DeviceRequests",
  "DeviceCgroupRules",
  "GroupAdd",
  "ExtraHosts",
  "Links",
  "Dns",
  "DnsOptions",
  "DnsSearch",
  "PidMode",
  "UTSMode",
  "UsernsMode",
  "Cgroup",
  "CgroupParent",
  "Sysctls",
  "Init",
  "AutoRemove",
  "PortBindings",
  "PublishAllPorts",
  "OomKillDisable",
];
const isUnset = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === false ||
  value === "" ||
  isDeepStrictEqual(value, []) ||
  isDeepStrictEqual(value, {});

function sameSetting(key: string, want: unknown, got: unknown): boolean {
  if (key === "CapAdd") return isUnset(got);
  if (key === "LogConfig") return record(got) && record(want) && got.Type === want.Type;
  if (key !== "Mounts") return isDeepStrictEqual(got, want);
  // The daemon leaves out a false ReadOnly and an empty list.
  const mounts = list(got).map((m) => (record(m) ? { ...m, ReadOnly: m.ReadOnly === true } : m));
  return isDeepStrictEqual(mounts, want);
}

/**
 * Name the first setting the daemon did not keep, or nothing when all of them match.
 * The daemon ignores what it does not know and validates little, so only this proves the request.
 */
export function difference(
  raw: Raw,
  body: CreateBody,
  network: string,
  imageEnv: unknown,
  running: boolean,
): string | undefined {
  const { Config, HostConfig } = raw;
  if (!record(Config) || !record(HostConfig)) return "HostConfig";
  // The image adds its own variables, and the request replaces those with the same name.
  const named = (entries: readonly unknown[]) =>
    entries.map((entry) => [String(entry).split("=", 1)[0], entry] as const);
  const env = new Map([...named(list(imageEnv)), ...named(body.Env)]);
  if (!isDeepStrictEqual(list(Config.Env).sort(), [...env.values()].sort())) return "Env";
  const { Hostname, User, Entrypoint, Cmd }: Partial<Raw> = { ...body };
  for (const [key, want] of Object.entries({ Hostname, User, Entrypoint, Cmd }))
    if (want !== undefined && !isDeepStrictEqual(Config[key], want)) return key;
  // Sandboxes are created from an immutable ID. Resources name an image by reference.
  if ((User === undefined ? Config.Image : raw.Image) !== body.Image) return "Image";
  for (const [key, want] of Object.entries(body.HostConfig))
    if (!sameSetting(key, want, HostConfig[key])) return `HostConfig.${key}`;
  const extra = unset.find((key) => !(key in body.HostConfig) && !isUnset(HostConfig[key]));
  if (extra) return `HostConfig.${extra}`;
  const { RestartPolicy } = HostConfig;
  if (!record(RestartPolicy) || !["", "no"].includes(String(RestartPolicy.Name))) return "HostConfig.RestartPolicy";
  if (!["", "private", "shareable"].includes(String(HostConfig.IpcMode ?? ""))) return "HostConfig.IpcMode";
  // An image may declare its own anonymous volumes, but only a resource image is allowed to.
  const mounted = list(raw.Mounts).filter((m) => !(User === undefined && record(m) && m.Type === "volume"));
  const expected = body.HostConfig.Mounts.map((m) => [m.Type, m.Source, m.Target, !m.ReadOnly]);
  const actual = mounted.map((m) => (record(m) ? [m.Type, m.Source, m.Destination, m.RW] : m));
  const byTarget = (a: unknown, b: unknown) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
  if (!isDeepStrictEqual(actual.sort(byTarget), expected.sort(byTarget))) return "Mounts";
  // Exactly the requested network. Until the first start the daemon gives only its name.
  const { NetworkMode, PortBindings = {} }: { NetworkMode: string; PortBindings?: Raw } = body.HostConfig;
  const [net, ...others] = attachedNetworks(raw);
  if (!net || others.length || (net[1].NetworkID ? net[1].NetworkID !== NetworkMode : running || net[0] !== network))
    return "Networks";
  const ports = record(raw.NetworkSettings) && record(raw.NetworkSettings.Ports) ? raw.NetworkSettings.Ports : {};
  for (const [port, bindings] of Object.entries(ports)) {
    const allowed = list(PortBindings[port]);
    const published = list(bindings);
    if (published.length > allowed.length || !published.every((one) => record(one) && one.HostIp === "127.0.0.1"))
      return "Ports";
  }
  return undefined;
}
