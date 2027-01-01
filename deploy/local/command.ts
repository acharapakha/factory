import { execFile } from "node:child_process";

export type Env = Readonly<Record<string, string>>;

export const pick = (env: NodeJS.ProcessEnv, names: readonly string[]): Env =>
  Object.fromEntries(names.flatMap((name) => (env[name] === undefined ? [] : [[name, env[name]]])));
/** What every program gets of the caller's environment. */
export const PLAIN = ["HOME", "LANG", "LOGNAME", "PATH", "TMPDIR", "TZ", "USER"];

const prefixed = (env: NodeJS.ProcessEnv, prefix: string) => Object.keys(env).filter((name) => name.startsWith(prefix));

export const forProgram = (env: NodeJS.ProcessEnv): Env => pick(env, [...PLAIN, ...prefixed(env, "LC_")]);

export const forDocker = (env: NodeJS.ProcessEnv): Env => ({
  ...forProgram(env),
  ...pick(env, prefixed(env, "DOCKER_")),
});

// Keep Compose inspection, startup and teardown on the same project and settings.
export const forStack = (env: NodeJS.ProcessEnv): Env => ({
  ...forDocker(env),
  ...pick(env, [
    "FACTORY_HOME", // stack.ts checks the incident register
    "COMPOSE_PROJECT_NAME",
    "COMPOSE_FILE",
    "COMPOSE_PATH_SEPARATOR",
    "COMPOSE_ENV_FILES",
    "COMPOSE_DISABLE_ENV_FILE",
    "COMPOSE_PROFILES",
    "POSTGRES_USER",
    "POSTGRES_PASSWORD",
    "POSTGRES_DB",
    "POSTGRES_PORT",
    "TEMPORAL_DB_PASSWORD",
    "FACTORY_MIGRATOR_PASSWORD",
    "FACTORY_APP_PASSWORD",
    "FACTORY_REMEDIATION_SVC_PASSWORD",
    "FACTORY_INGRESS_PASSWORD",
    "FACTORY_SUPERVISOR_PASSWORD",
    "FACTORY_PROXY_PASSWORD",
    "TEMPORAL_PORT",
    "TEMPORAL_UI_PORT",
    "TEMPORAL_NAMESPACE",
    "NATS_PORT",
    "OTLP_GRPC_PORT",
    "OTLP_HTTP_PORT",
    "JAEGER_UI_PORT",
  ]),
});

export type CommandResult =
  { kind: "ok"; stdout: string } | { kind: "timeout" } | { kind: "refused"; stderr: string; detail?: string };

export function askResult(file: string, args: readonly string[], env: Env, raw = false): Promise<CommandResult> {
  return new Promise((done) => {
    const options = { env, cwd: import.meta.dirname, timeout: 30_000, maxBuffer: 1 << 24 };
    execFile(file, args, options, (error, out, stderr) => {
      if (!error) done({ kind: "ok", stdout: raw ? out : out.trim() });
      // execFile sets killed when it sends the timeout signal. A buffer overflow has its own error code.
      else if (error.killed && error.signal === "SIGTERM" && error.code == null) done({ kind: "timeout" });
      else {
        const { code, signal } = error;
        // The execution error's message embeds command arguments and stderr.
        let detail = "no process status available";
        if (typeof code === "string") detail = code;
        else if (signal) detail = `signal ${signal}`;
        else if (typeof code === "number") detail = `exit status ${code}`;
        done({ kind: "refused", stderr, detail });
      }
    });
  });
}

export async function ask(file: string, args: readonly string[], env: Env, raw = false): Promise<string | undefined> {
  const result = await askResult(file, args, env, raw);
  return result.kind === "ok" ? result.stdout : undefined;
}
