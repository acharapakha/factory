import { execFile } from "node:child_process";
import { join } from "node:path";
import { environmentBinding } from "../commands.ts";
import type { Io } from "../registry.ts";
import type { OfflineTakeover } from "../terminal-commands.ts";
import { factoryRegistry } from "../verbs.ts";

function localUrl(address: string) {
  const url = URL.parse(address);
  return url?.protocol === "http:" &&
    url.hostname === "127.0.0.1" &&
    url.pathname === "/" &&
    !url.search &&
    !url.hash &&
    !url.username &&
    !url.password
    ? url
    : undefined;
}

function stoppedTakeover(env: NodeJS.ProcessEnv): OfflineTakeover | undefined {
  if (env.FACTORY_TOKEN_FILE !== undefined || (env.FACTORY_API_URL && !localUrl(env.FACTORY_API_URL))) return undefined;
  const root = join(import.meta.dirname, "../../../..");
  return async (item, command, project) => {
    const { token, baseUrl } = environmentBinding(env);
    const url = localUrl(baseUrl);
    if (!url) return undefined;
    const args = [join(root, "deploy/local/factory.ts"), "take-over", item, command, ...(project ? [project] : [])];
    return new Promise((done) => {
      execFile(
        process.execPath,
        args,
        {
          cwd: root,
          env: {
            ...env,
            FACTORY_PORT: env.FACTORY_PORT ?? url.port,
            FACTORY_API_URL: url.origin,
            FACTORY_TOKEN: token,
          },
        },
        (error, stdout, stderr) => {
          if (error) {
            const problem = stderr.trim();
            done({
              problem:
                typeof error.code === "number" && problem && !problem.includes("\n")
                  ? problem
                  : "Cannot confirm offline takeover. Check the local factory and repeat the same command.",
            });
            return;
          }
          try {
            done(JSON.parse(stdout));
          } catch {
            done({ problem: "Cannot read the takeover result. Check the takeovers directory in FACTORY_HOME." });
          }
        },
      );
    });
  };
}

export function main(argv: readonly string[], env: NodeJS.ProcessEnv, io: Io) {
  return factoryRegistry(() => environmentBinding(env), { env, offlineTakeover: stoppedTakeover(env) }).run(argv, io);
}
