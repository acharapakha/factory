import { afterEach, mock, spyOn } from "bun:test";
import fs from "node:fs/promises";
import { failGit } from "./git.ts";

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
  let calls = 0;
  failGit((step) => {
    if (step !== command || ++calls > times) return;
    if (cause === "missing") return { code: "ENOENT", stderr: "" };
    if (cause === "killed") return { code: 1, killed: true, stderr: "" };
    return { code: 128, stderr: MESSAGES[cause] };
  });
  return () => calls;
}
