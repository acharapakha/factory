import { createHash, timingSafeEqual } from "node:crypto";
import { isIPv4 } from "node:net";
import { isAbsolute } from "node:path";
import { type NpmRegistry, npmHost } from "./npm.ts";

export interface Run {
  readonly file: string;
  /** SHA-256 of the run's token. The token itself is never in the settings. */
  readonly tokenSha256: Buffer;
  /** This proxy's own address on the run's network. A connection that arrived elsewhere isn't the run's. */
  readonly proxyAddress: string;
  readonly hosts: ReadonlySet<string> | "any";
  readonly npmRegistry?: NpmRegistry;
}

/** A full lower-case DNS name with a letter in its last label, so never an address and never a pattern. */
export const isHostName = (name: string): boolean =>
  name.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(name);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const hasOnly = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).sort().join() === [...keys].sort().join();

function readRegistry(value: unknown): NpmRegistry {
  if (!isRecord(value) || !hasOnly(value, ["url", "credential", "privateNetwork"])) throw new Error("npmRegistry");
  const { url, credential, privateNetwork } = value;
  const host =
    typeof url === "string" && /^https:\/\/([a-z0-9.-]+)(?:\/(?:[a-zA-Z0-9_~-][a-zA-Z0-9._~-]*\/)*)?$/.exec(url)?.[1];
  if (
    typeof url !== "string" ||
    !host ||
    !isHostName(host) ||
    host === npmHost ||
    typeof credential !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(credential) ||
    typeof privateNetwork !== "boolean"
  )
    throw new Error("npmRegistry");
  return { url: url.endsWith("/") ? url : `${url}/`, credential, privateNetwork };
}

function readRun(value: unknown, file: string): Run {
  if (
    !isRecord(value) ||
    !hasOnly(value, ["tokenSha256", "proxyAddress", "hosts", ...("npmRegistry" in value ? ["npmRegistry"] : [])])
  )
    throw new Error("run");
  const { tokenSha256, proxyAddress, hosts } = value;
  if (typeof tokenSha256 !== "string" || !/^[a-f0-9]{64}$/.test(tokenSha256)) throw new Error("tokenSha256");
  if (typeof proxyAddress !== "string" || !isIPv4(proxyAddress)) throw new Error("proxyAddress");
  const run = {
    file,
    tokenSha256: Buffer.from(tokenSha256, "hex"),
    proxyAddress,
    ...("npmRegistry" in value && { npmRegistry: readRegistry(value.npmRegistry) }),
  };
  if (hosts === "any") return { ...run, hosts };
  if (!Array.isArray(hosts)) throw new Error("hosts");
  const names = hosts.map((host: unknown) => {
    if (typeof host !== "string" || !isHostName(host)) throw new Error("hosts");
    return host;
  });
  return { ...run, hosts: new Set(names) };
}

/** Throws on anything it doesn't know, so a mistake in the settings never opens a way out. */
export function readSettings(text: string, file: string): readonly Run[] {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || !hasOnly(value, ["version", "runs"]) || value.version !== 1 || !Array.isArray(value.runs))
    throw new Error("settings");
  return value.runs.map((run: unknown) => readRun(run, file));
}

/** The digest of the token in a proxy login, which has the token as its user name and no password. */
export function tokenDigest(header: string | undefined): Buffer | undefined {
  const encoded = /^Basic ([A-Za-z0-9+/]+={0,2})$/i.exec(header ?? "")?.[1];
  if (encoded === undefined) return undefined;
  const token = /^([^:]+):$/.exec(Buffer.from(encoded, "base64").toString("latin1"))?.[1];
  return token === undefined ? undefined : createHash("sha256").update(token, "latin1").digest();
}

/** The run that a connection belongs to: both its token and the network it arrived on must be that run's. */
export const findRun = (runs: readonly Run[], digest: Buffer, localAddress: string): Run | undefined =>
  runs.find((run) => run.proxyAddress === localAddress && timingSafeEqual(run.tokenSha256, digest));

export function proxySettings(settingsFile: string | undefined, args: readonly string[]) {
  if (!settingsFile || !isAbsolute(settingsFile)) throw new Error("FACTORY_PROXY_SETTINGS must be an absolute path");
  if (args.length) throw new Error("Unexpected arguments");
  return settingsFile;
}
