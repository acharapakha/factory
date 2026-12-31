// The proxy as a program of this computer, for a project whose work runs without a container.
import type { Env } from "./command.ts";
import type { Program } from "./supervisor.ts";

/** Another program could answer on the port. Only the proxy names its refusal of a caller without a token. */
async function answers(line: string): Promise<string | undefined> {
  const { port } = JSON.parse(line);
  const signal = AbortSignal.timeout(10_000);
  const reply = await fetch(`http://127.0.0.1:${port}/`, { signal }).catch(() => undefined);
  await reply?.body?.cancel();
  return reply?.headers.has("X-Proxy-Answer") ? undefined : `did not answer on port ${port}`;
}

/** The system chooses the port while the proxy binds it, so two starts at the same time can't get the same one. */
export function machineProxy(cwd: string, settings: string, env: Env): Program {
  return {
    name: "machine proxy",
    command: [process.execPath, "apps/proxy/src/main.ts"],
    cwd,
    env: { ...env, FACTORY_PROXY_SETTINGS: settings, FACTORY_PROXY_PORT: "0" },
    ready: /"ready":true/,
    answers,
  };
}
