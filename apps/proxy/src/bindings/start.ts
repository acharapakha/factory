import { networkInterfaces } from "node:os";
import { proxySettings } from "./settings.ts";
import { startProxy } from "./tunnels.ts";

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
    // Run networks are attached while the proxy runs, so it listens on every address and checks where a caller arrived.
    // What it has now is the container runtime's default network. No run is on it, but other containers are. Those that
    // reach a run's address from there are closed because they aren't in that run's network.
    const closedAddresses = Object.values(networkInterfaces()).flatMap((all = []) =>
      all.flatMap(({ address, internal }) => (internal ? [] : [address])),
    );
    return await start({
      settingsFile,
      host: "0.0.0.0",
      port: 8080,
      log: (entry) => stdout(`${JSON.stringify(entry)}\n`),
      closedAddresses,
    });
  } catch (error) {
    stderr(`Proxy stopped: ${error instanceof Error ? error.message : "unknown error"}\n`);
    exit(1);
  }
}
