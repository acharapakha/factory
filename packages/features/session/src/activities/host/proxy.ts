import { isIPv4 } from "node:net";
import { resolve } from "node:path";
import type { NetworkHandle } from "@acharapakha/factory-ports/container-runtime";
import type { NpmRegistry, SandboxHosts, SessionHostOptions } from "./bindings.ts";
import { fromEngine, hash, Refusal, read, replace, requireHost } from "./private.ts";

type Entry = { tokenSha256: string; proxyAddress: string; hosts: SandboxHosts; npmRegistry?: NpmRegistry };
const loopback = "localhost,127.0.0.1,::1,[::1]";
export const loopbackProxyEnv = { NO_PROXY: loopback, no_proxy: loopback } as const;

function entry(value: unknown): value is Entry {
  return (
    !!value &&
    typeof value === "object" &&
    Object.keys(value).length === ("npmRegistry" in value ? 4 : 3) &&
    (!("npmRegistry" in value) ||
      (!!value.npmRegistry &&
        typeof value.npmRegistry === "object" &&
        Object.keys(value.npmRegistry).length === 3 &&
        "url" in value.npmRegistry &&
        typeof value.npmRegistry.url === "string" &&
        "credential" in value.npmRegistry &&
        typeof value.npmRegistry.credential === "string" &&
        "privateNetwork" in value.npmRegistry &&
        typeof value.npmRegistry.privateNetwork === "boolean")) &&
    "tokenSha256" in value &&
    typeof value.tokenSha256 === "string" &&
    /^[a-f0-9]{64}$/.test(value.tokenSha256) &&
    "proxyAddress" in value &&
    typeof value.proxyAddress === "string" &&
    isIPv4(value.proxyAddress) &&
    "hosts" in value &&
    (value.hosts === "any" || (Array.isArray(value.hosts) && value.hosts.every((h) => typeof h === "string")))
  );
}

interface Writer {
  tail: Promise<void>;
  revoked: Set<string>;
  stopped: boolean;
}
const writers = new Map<string, Writer>();
const stopped = "proxy_writer_stopped";

/** A timed-out rename may still complete. Only a new runner can safely resume writes to this file. */
async function inTurn(writer: Writer, host: SessionHostOptions, update: () => Promise<void>) {
  const late = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    writer.stopped = true;
    late.reject(new Refusal(stopped));
  }, 10_000);
  try {
    requireHost(!writer.stopped, stopped);
    await Promise.race([update(), late.promise]);
  } finally {
    clearTimeout(timer);
    if (writer.stopped)
      host.report(stopped, "Check the disk that holds the proxy settings, then stop the factory and start it again.");
  }
}

// Several hosts in this process may share one proxy settings file. Serialize the entire read-modify-replace.
export async function publish(host: SessionHostOptions, key: string, add?: Entry) {
  requireHost(host.proxy?.settingsFile, "proxy_missing");
  const file = resolve(host.proxy.settingsFile);
  const writer = writers.get(file) ?? { tail: Promise.resolve(), revoked: new Set<string>(), stopped: false };
  writers.set(file, writer);
  const next = writer.tail.then(() =>
    inTurn(writer, host, async () => {
      // Keep failed revocations until a successful replacement removes them, even on another project's attach.
      if (!add) writer.revoked.add(key);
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
      const runs = data.runs.filter((run) => run.tokenSha256 !== key && !writer.revoked.has(run.tokenSha256));
      if (add) runs.push(add);
      requireHost(!writer.stopped, stopped);
      await replace(file, JSON.stringify({ version: 1, runs }), 0o644);
      writer.revoked.clear();
    }),
  );
  const release = () => {
    if (writer.tail === settled && !writer.stopped && !writer.revoked.size) writers.delete(file);
  };
  const settled = next.then(release, release);
  writer.tail = settled;
  return next;
}

async function connect(
  containers: SessionHostOptions["containers"],
  network: NetworkHandle | undefined,
  containerId: string,
) {
  requireHost(network, "network_unavailable");
  fromEngine(
    await containers.connectNetwork(network.id, network.scope, { role: "proxy", containerId }),
    "proxy_connection_failed",
  );
  const info = fromEngine(await containers.inspectNetwork(network.id, network.scope), "network_unavailable");
  const proxyAddress = info.endpoints.find((e) => e.containerId === containerId)?.ipv4;
  requireHost(info.internal && proxyAddress && isIPv4(proxyAddress), "proxy_address_missing");
  return { proxyAddress, port: 8080 };
}

export async function attach(
  host: SessionHostOptions,
  network: NetworkHandle | undefined,
  hosts: SandboxHosts,
  token: string,
  npmRegistry?: NpmRegistry,
) {
  const { proxy } = host;
  requireHost(proxy, "proxy_missing");
  const { proxyAddress, port } =
    "containerId" in proxy
      ? await connect(host.containers, network, proxy.containerId)
      : { proxyAddress: "127.0.0.1", port: proxy.port };
  const tokenSha256 = hash(token).slice(7);
  await publish(host, tokenSha256, { tokenSha256, proxyAddress, hosts, ...(npmRegistry && { npmRegistry }) });
  // On this machine tools need the empty password spelled out: without it git asks for one and pip is refused.
  const user = "containerId" in proxy ? token : `${token}:`;
  const url = `http://${user}@${proxyAddress}:${port}`;
  return {
    HTTPS_PROXY: url,
    HTTP_PROXY: url,
    ...(hosts === "any" && { https_proxy: url, http_proxy: url }),
    ...loopbackProxyEnv,
  };
}
