import { execFile } from "node:child_process";

export type Env = Readonly<Record<string, string>>;

export const pick = (env: NodeJS.ProcessEnv, names: readonly string[]): Env =>
  Object.fromEntries(names.flatMap((name) => (env[name] === undefined ? [] : [[name, env[name]]])));
/** What every program gets of the caller's environment. */
export const PLAIN = ["HOME", "LANG", "LOGNAME", "PATH", "TMPDIR", "TZ", "USER"];

export function ask(file: string, args: readonly string[], env: Env, raw = false): Promise<string | undefined> {
  return new Promise((done) => {
    const options = { env, cwd: import.meta.dirname, timeout: 30_000, maxBuffer: 1 << 24 };
    execFile(file, args, options, (error, out) => done(error ? undefined : raw ? out : out.trim()));
  });
}
