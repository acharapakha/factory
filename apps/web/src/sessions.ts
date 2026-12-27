import { createHash, randomBytes, randomInt } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const CODE_MS = 5 * 60_000;
const TRIES = 5;
const LOCK_MS = 5_000;
export const SESSION_MS = 30 * 24 * 3_600_000;
/** Without signs that look alike. */
const SIGNS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

interface Code {
  readonly digest: string;
  readonly expiresAt: number;
  readonly tries: number;
}
interface Session {
  readonly digest: string;
  readonly expiresAt: number;
}
export type Entry =
  /** The browser has to send both. It gives `session` to every port of the board's name, and `key` to the page alone. */
  | { readonly ok: true; readonly session: string; readonly key: string }
  /** `no_code`: none was made, or it is used, too old or was tried too often. */
  | { readonly ok: false; readonly problem: "wrong_code" | "no_code" };

const digestOf = (text: string) => createHash("sha256").update(text).digest("hex");
const secret = () => randomBytes(32).toString("base64url");

/**
 * Who may open the board. A one-time code opens a session in one browser. Both lie in a private folder, only as
 * digests, so that another program can make a code and a restart signs nobody out.
 */
export function sessions(folder: string, now: () => number = Date.now) {
  if (!isAbsolute(folder)) throw new Error("FACTORY_BOARD_ROOT must be an absolute path");
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const info = lstatSync(folder);
  if (!info.isDirectory() || realpathSync(folder) !== folder || info.uid !== process.getuid?.() || info.mode & 0o077)
    throw new Error(`${folder} must be a real folder that only you can open. Run: chmod 700 '${folder}'`);

  const read = <T>(name: string): T | undefined => {
    let text: string;
    try {
      text = readFileSync(join(folder, name), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
    return JSON.parse(text);
  };
  const write = (name: string, value: unknown) => {
    const next = join(folder, `${name}.${randomBytes(8).toString("hex")}.new`);
    writeFileSync(next, JSON.stringify(value), { mode: 0o600, flag: "wx" });
    chmodSync(next, 0o600);
    renameSync(next, join(folder, name));
  };
  /**
   * One change of a code at a time, also between the server and the command that makes one. The system gives the lock
   * back when its process ends.
   */
  const alone = <T>(change: () => T): T => {
    const lock = new DatabaseSync(join(folder, "lock"), { timeout: LOCK_MS });
    try {
      lock.exec("BEGIN EXCLUSIVE");
      return change();
    } finally {
      lock.close();
    }
  };
  const open = () => (read<Session[]>("sessions.json") ?? []).filter(({ expiresAt }) => expiresAt > now());

  return {
    /** Makes a new code. An earlier one no longer works. */
    newCode(): string {
      const code = Array.from({ length: 8 }, () => SIGNS[randomInt(SIGNS.length)]).join("");
      alone(() =>
        write("code.json", { digest: digestOf(code), expiresAt: now() + CODE_MS, tries: TRIES } satisfies Code),
      );
      return `${code.slice(0, 4)}-${code.slice(4)}`;
    },
    enter: (typed: string): Entry =>
      alone(() => {
        const code = read<Code>("code.json");
        if (!code || code.expiresAt <= now() || code.tries < 1) return { ok: false, problem: "no_code" };
        if (digestOf(typed.toUpperCase().replace(/[\s-]/g, "")) !== code.digest) {
          write("code.json", { ...code, tries: code.tries - 1 });
          return { ok: false, problem: code.tries > 1 ? "wrong_code" : "no_code" };
        }
        rmSync(join(folder, "code.json"));
        const [session, key] = [secret(), secret()];
        write("sessions.json", [...open(), { digest: digestOf(`${session}.${key}`), expiresAt: now() + SESSION_MS }]);
        return { ok: true, session, key };
      }),
    knows(session: string | undefined, key: string | undefined): boolean {
      if (session === undefined || key === undefined) return false;
      const digest = digestOf(`${session}.${key}`);
      return open().some((each) => each.digest === digest);
    },
    leave(session: string | undefined, key: string | undefined): boolean {
      if (session === undefined || key === undefined) return false;
      const digest = digestOf(`${session}.${key}`);
      return alone(() => {
        const current = open();
        const remaining = current.filter((each) => each.digest !== digest);
        if (remaining.length === current.length) return false;
        write("sessions.json", remaining);
        return true;
      });
    },
  };
}
