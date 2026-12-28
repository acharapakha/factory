import childProcess, { type ExecFileOptionsWithBufferEncoding } from "node:child_process";
import type { TestContext } from "node:test";

/** Simulate a kill or start a missing executable in the temporary mirror. All other calls run as usual. */
export function interruptGit(t: TestContext, command: string, times = 1, cause: "killed" | "missing" = "killed") {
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
      const error = Object.assign(new Error("private arguments"), { killed: true, signal: "SIGKILL" });
      queueMicrotask(() => done(error, Buffer.alloc(0), Buffer.alloc(0)));
      return {};
    },
  );
  return () => calls;
}
