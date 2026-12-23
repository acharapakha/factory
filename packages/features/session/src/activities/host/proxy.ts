import { isIPv4 } from "node:net";
import type { NetworkHandle } from "@acharapakha/factory-ports/container-runtime";
import type { SessionHostOptions } from "./bindings.ts";
import { hash, read, replace, requireHost, take } from "./private.ts";

type Entry = { tokenSha256: string; proxyAddress: string; hosts: readonly string[] };
function entry(value: unknown): value is Entry {
  return (
    !!value &&
    typeof value === "object" &&
    Object.keys(value).length === 3 &&
    "tokenSha256" in value &&
    typeof value.tokenSha256 === "string" &&
    /^[a-f0-9]{64}$/.test(value.tokenSha256) &&
    "proxyAddress" in value &&
    typeof value.proxyAddress === "string" &&
    isIPv4(value.proxyAddress) &&
    "hosts" in value &&
    Array.isArray(value.hosts) &&
    value.hosts.every((h) => typeof h === "string")
  );
}
// One worker writes this file. Keep the entries for its other networks.
export async function publish(host: SessionHostOptions, key: string, add?: Entry) {
  const file = host.proxy?.settingsFile;
  requireHost(file, "proxy_missing");
  const raw = await read(file);
  const data: unknown = raw === undefined ? { version: 1, runs: [] } : JSON.parse(raw);
  requireHost(
    data &&
      typeof data === "object" &&
      Object.keys(data).length === 2 &&
      "version" in data &&
      data.version === 1 &&
      "runs" in data &&
      Array.isArray(data.runs) &&
      data.runs.every(entry),
    "proxy_settings_invalid",
  );
  const runs = data.runs.filter((run) => run.tokenSha256 !== key);
  if (add) runs.push(add);
  await replace(file, JSON.stringify({ version: 1, runs }), 0o644);
}
export async function attach(
  host: SessionHostOptions,
  network: NetworkHandle,
  hosts: readonly string[],
  token: string,
) {
  const { containers, proxy } = host;
  requireHost(proxy, "proxy_missing");
  const { containerId } = proxy;
  take(
    await containers.connectNetwork(network.id, network.scope, { role: "proxy", containerId }),
    "proxy_connection_failed",
  );
  const info = take(await containers.inspectNetwork(network.id, network.scope), "network_unavailable");
  const proxyAddress = info.endpoints.find((e) => e.containerId === containerId)?.ipv4;
  requireHost(info.internal && proxyAddress && isIPv4(proxyAddress), "proxy_address_missing");
  const tokenSha256 = hash(token).slice(7);
  await publish(host, tokenSha256, { tokenSha256, proxyAddress, hosts });
  const url = `http://${token}@${proxyAddress}:8080`;
  return { HTTPS_PROXY: url, HTTP_PROXY: url, NO_PROXY: "" };
}
