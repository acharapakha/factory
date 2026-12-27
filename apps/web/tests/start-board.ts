import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { join } from "node:path";
import { createInterface } from "node:readline";

export const MAIN = join(import.meta.dirname, "../src/main.ts");

async function freePort(): Promise<string> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  await new Promise((done) => server.close(done));
  return String(typeof address === "object" && address ? address.port : 0);
}

/**
 * Starts the board and waits until it is ready. Without a port in `env` it takes a free one and writes it there. Another
 * program can be faster at that port, so then it tries another one. `lives` ends what it is given after the test.
 */
export async function startBoard(
  env: NodeJS.ProcessEnv,
  lives: (child: ChildProcess) => ChildProcess,
  more: NodeJS.ProcessEnv = {},
): Promise<ChildProcess> {
  const picks = env.FACTORY_BOARD_PORT === undefined;
  for (let tries = 1; ; tries += 1) {
    if (picks) env.FACTORY_BOARD_PORT = await freePort();
    const child = spawn(process.execPath, [MAIN], { env: { ...env, ...more }, stdio: ["ignore", "pipe", "pipe"] });
    lives(child);
    const closed = once(child, "close");
    let said = "";
    child.stderr.on("data", (chunk) => {
      said += chunk;
      process.stderr.write(chunk);
    });
    const limit = setTimeout(() => child.kill("SIGKILL"), 30_000);
    const ready = await new Promise<boolean>((done) => {
      createInterface({ input: child.stdout })
        .on("line", (line) => {
          if (line.startsWith("Board ready: ")) done(true);
        })
        .on("close", () => done(false));
    });
    clearTimeout(limit);
    if (ready) return child;
    // Its output has ended, so it can't become ready any more, even if it still runs.
    child.kill("SIGKILL");
    await closed;
    const taken = said.startsWith(`Another program uses port ${env.FACTORY_BOARD_PORT} of `);
    if (!picks || !taken || tries === 3) throw new Error(`The board did not start: ${said}`);
  }
}
