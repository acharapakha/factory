import childProcess, { type ExecFileOptionsWithBufferEncoding } from "node:child_process";
import type { TestContext } from "node:test";

/** Simulate a kill or a full disk, or start a missing executable, in the temporary mirror. Other calls run as usual. */
export function interruptGit(
  t: TestContext,
  command: string,
  times = 1,
  cause: "killed" | "missing" | "full" = "killed",
) {
  const { execFile } = childProcess;
  let calls = 0;
  t.mock.method(
    childProcess,
    "execFile",
    (
      file: string,
      args: string[],
      options: ExecFileOptionsWithBufferEncoding,
      done: (error: Error | null, stdout: Buffer, stderr: Buffer) => void,
    ) => {
      if (file !== "git" || !args.includes(command) || ++calls > times) return execFile(file, args, options, done);
      if (cause === "missing") return execFile("./missing-git", args, options, done);
      const how = cause === "full" ? { killed: false, code: 128 } : { killed: true, signal: "SIGKILL" };
      const stderr = cause === "full" ? "fatal: cannot write private/path: No space left on device\n" : "";
      const error = Object.assign(new Error("private arguments"), how);
      queueMicrotask(() => done(error, Buffer.alloc(0), Buffer.from(stderr)));
      return {};
    },
  );
  return () => calls;
}
