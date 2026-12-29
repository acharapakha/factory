import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { randomInt } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { freePorts } from "../deploy/local/test/free-ports.ts";
import { emptyHome } from "./first-ticket-home.ts";

function drawNext(place: number) {
  let drawn = false;
  return {
    drawn: () => drawn,
    ports: (count: number) =>
      freePorts(count, (min, max) => {
        if (drawn) return randomInt(min, max);
        drawn = true;
        return place / 16;
      }),
  };
}

/** Binds the port. Gives the function that releases it, or nothing when it is in use. */
const bind = (port: number) =>
  new Promise<(() => Promise<unknown>) | undefined>((done) => {
    const server = createServer().once("error", () => done(undefined));
    server.listen(port, "127.0.0.1", () => done(() => new Promise((closed) => server.close(closed))));
  });
const isFree = async (port: number) => {
  const release = await bind(port);
  await release?.();
  return release !== undefined;
};
/** The port that is held for a home lies before the ones it uses. */
const heldFor = ({ env }: Awaited<ReturnType<typeof emptyHome>>) => Number(env.FACTORY_PORT) - 8;

async function closeFixtures(cleanups: (() => unknown)[]) {
  const errors: unknown[] = [];
  for (const clean of cleanups.splice(0).reverse()) {
    try {
      await clean();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
}

describe("first ticket machine", () => {
  describe("", () => {
    const cleanups: (() => void)[] = [];
    const register = (clean: () => void) => {
      cleanups.push(clean);
    };
    let home: Awaited<ReturnType<typeof emptyHome>>;
    beforeEach(async () => {
      home = await emptyHome(register);
    });
    afterEach(() => closeFixtures(cleanups));

    // Why: the ports are bound minutes after they were chosen and again after each stop. Until then another live test on
    // this machine found them free, too, and the API of one of the two ended at its start.
    it("two live tests side by side never get the same ports", async () => {
      const one = heldFor(home);
      const { drawn, ports } = drawNext(one);
      const other = heldFor(await emptyHome(register, ports));
      if (!drawn()) expect.unreachable();
      if (!(Math.abs(one - other) >= 16)) expect.unreachable();
    });

    // The stack and its programs still use the ports and write to the home during shutdown.
    it("the ports stay taken and the home stays there while a live test cleans up", async () => {
      expect(await isFree(heldFor(home))).toBe(false);
      expect(existsSync(home.user)).toBe(true);
      expect(cleanups).toHaveLength(1);
    });
  });

  const cleanups: (() => unknown)[] = [];
  afterEach(() => closeFixtures(cleanups));

  // Why: a place that can't be used would be missing for the other live tests until this one ends.
  it("a place with a port in use is given back", async () => {
    let place = 0;
    let release: Awaited<ReturnType<typeof bind>>;
    while (release === undefined) {
      place = randomInt(1_250, 2_048) * 16;
      if (await isFree(place)) release = await bind(place + 1);
    }
    cleanups.push(release);
    const { drawn, ports } = drawNext(place);
    await emptyHome((clean) => cleanups.push(clean), ports);
    if (!drawn()) expect.unreachable();
    if (!(await isFree(place))) expect.unreachable();
  });
});
