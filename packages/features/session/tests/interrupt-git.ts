import { afterEach, mock, spyOn } from "bun:test";
import childProcess, { type ExecFileOptionsWithBufferEncoding } from "node:child_process";
import fs from "node:fs/promises";

afterEach(() => {
  mock.restore();
});

const MESSAGES = {
  full: "fatal: cannot write private/path: No space left on device\n",
  diskspace: "fatal: sha1 file 'private/path' write error. Out of diskspace\n",
  quota: "fatal: unable to write: Disc quota exceeded\n",
  broken: "error: private/path: object corrupt or missing\n",
  memory: "fatal: Out of memory, malloc failed (tried to allocate 16384 bytes)\n",
};

/** The first removals fail as on a faulty disk. Later ones run as usual. */
export function failRemovals(times: number, name = "", after = () => {}) {
  const { rm } = fs;
  let calls = 0;
  spyOn(fs, "rm").mockImplementation(async (...args: Parameters<typeof rm>) => {
    if (String(args[0]).includes(name) && ++calls <= times)
      throw Object.assign(new Error(`EIO: rm '${args[0]}'`), { code: "EIO" });
    await rm(...args);
    if (calls > times) after();
  });
}

/** Simulate a kill or a full machine, or start a missing executable, in the temporary mirror. Other calls run as usual. */
export function interruptGit(
  command: string,
  times = 1,
  cause: "killed" | "missing" | keyof typeof MESSAGES = "killed",
) {
  const { execFile } = childProcess;
  let calls = 0;
  spyOn(childProcess, "execFile").mockImplementation(
    (
      file: string,
      args: string[],
      options: ExecFileOptionsWithBufferEncoding,
      done: (error: Error | null, stdout: Buffer, stderr: Buffer) => void,
    ) => {
      if (file !== "git" || !args.includes(command) || ++calls > times) return execFile(file, args, options, done);
      if (cause === "missing") return execFile("./missing-git", args, options, done);
      const how = cause === "killed" ? { killed: true, signal: "SIGKILL" } : { killed: false, code: 128 };
      const stderr = cause === "killed" ? "" : MESSAGES[cause];
      const error = Object.assign(new Error("private arguments"), how);
      queueMicrotask(() => done(error, Buffer.alloc(0), Buffer.from(stderr)));
      return {};
    },
  );
  return () => calls;
}
