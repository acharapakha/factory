import { randomInt } from "node:crypto";
import { createServer, type Server } from "node:net";

/** Ports of one test process: the first is held, the others are used. */
const PLACE = 16;

/**
 * The first of `count` free ports. They are bound only later and again after each stop, so they lie below the ports that
 * Linux (from 32768) and macOS (from 49152) give to connections. One of those can be in use again at any moment.
 * The port before them stays bound until this process ends, so that another test on this machine takes other ones.
 * A hook would release it too early: hooks run in the order they were added, so the stack and the programs stop later.
 */
export async function freePorts(
  count: number,
  draw: (min: number, max: number) => number = randomInt,
): Promise<number> {
  for (let tries = 0; tries < 100; tries += 1) {
    const held = createServer();
    const place = draw(20_000 / PLACE, 32_768 / PLACE) * PLACE;
    if (!(await listens(held, place))) continue;
    const first = place + 1;
    const free = await Promise.all(Array.from({ length: count }, (_, next) => isFree(first + next)));
    if (free.every(Boolean)) {
      held.unref();
      return first;
    }
    await new Promise((done) => held.close(done));
  }
  throw new Error(`No ${count} free ports in a row in 100 tries`);
}
const listens = (server: Server, port: number) =>
  new Promise<boolean>((done, fail) => {
    server.once("error", (error: NodeJS.ErrnoException) => (error.code === "EADDRINUSE" ? done(false) : fail(error)));
    server.listen(port, "127.0.0.1", () => done(true));
  });
async function isFree(port: number) {
  const server = createServer();
  const free = await listens(server, port);
  if (free) await new Promise((done) => server.close(done));
  return free;
}
