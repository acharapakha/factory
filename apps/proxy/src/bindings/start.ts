import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { proxySettings } from "./settings.ts";
import { type Entry, startProxy } from "./tunnels.ts";

const interfaces = () => Object.values(networkInterfaces()).flatMap((all = []) => all);

interface ProxyRuntime {
  readonly stdout: (line: string) => unknown;
  readonly stderr: (line: string) => unknown;
  readonly exit: (code: number) => void;
  readonly start?: typeof startProxy;
}

export async function runProxy(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  { stdout, stderr, exit, start = startProxy }: ProxyRuntime,
) {
  try {
    const settingsFile = proxySettings(env.FACTORY_PROXY_SETTINGS, args);
    const log = (entry: Entry) => stdout(`${JSON.stringify(entry)}\n`);
    const value = env.FACTORY_PROXY_PORT;
    if (value !== undefined) {
      const port = Number(value);
      if (!/^\d+$/.test(value) || port > 65_535) throw new Error("FACTORY_PROXY_PORT is not a port");
      return await start({
        settingsFile,
        host: "127.0.0.1",
        port,
        log,
        ownAddresses: () => interfaces().map(({ address }) => address),
      }).catch((error: NodeJS.ErrnoException) => {
        if (error.syscall !== "listen") throw error;
        throw new Error(`${port ? `Port ${port} can't` : "No free port can"} be used on 127.0.0.1 (${error.code})`);
      });
    }
    // Run networks are attached while the proxy runs, so it listens on every address and checks where a caller arrived.
    // What it has now is the container runtime's default network. No run is on it, but other containers are. Those that
    // reach a run's address from there are closed because they aren't in that run's network.
    return await start({
      settingsFile,
      host: "0.0.0.0",
      npmCredentials: join(settingsFile, "npm-credentials"),
      port: 8080,
      log,
      closedAddresses: interfaces().flatMap(({ address, internal }) => (internal ? [] : [address])),
    });
  } catch (error) {
    stderr(`Proxy stopped: ${error instanceof Error ? error.message : "unknown error"}\n`);
    exit(1);
  }
}
