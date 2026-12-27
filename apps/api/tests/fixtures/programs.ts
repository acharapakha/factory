import type { Readable } from "node:stream";

/** The longest a test waits for a program it started. A slow machine keeps it, and a program that hangs still fails. */
export const PROGRAM_LIMIT_MS = 30_000;

export async function waitForApi(stdout: Readable, closed: Promise<unknown[]>, limit = PROGRAM_LIMIT_MS) {
  let output = "";
  const { promise: announced, resolve: ready } = Promise.withResolvers<string>();
  const onData = (chunk: string) => {
    output += chunk;
    const url = /^Listening on (http:\/\/\S+)\r?\n/m.exec(output)?.[1];
    if (url) ready(url);
  };
  stdout.setEncoding("utf8").on("data", onData);
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`API readiness timed out. ${output}`)), limit);
  });
  try {
    return await Promise.race([
      announced,
      closed.then(([code, signal]) => {
        throw new Error(`API closed before readiness (${signal ?? code}). ${output}`);
      }),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
    stdout.off("data", onData);
  }
}
