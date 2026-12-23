import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { existsSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { createServer } from "node:net";
import { type TestContext, test } from "node:test";
import { emptyHome } from "./first-ticket-machine.ts";

const { randomInt } = crypto;

/** Makes the next draw of a place give this one. Later draws are real. Says whether it was drawn. */
function drawNext(t: TestContext, place: number) {
  let drawn = false;
  t.mock.method(crypto, "randomInt", (from: number, to: number) => {
    if (drawn) return randomInt(from, to);
    drawn = true;
    return place / 16;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  return () => drawn;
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

// Why: the ports are bound minutes after they were chosen and again after each stop. Until then another live test on
// this machine found them free, too, and the API of one of the two ended at its start.
test("two live tests side by side never get the same ports", async (t) => {
  const one = heldFor(await emptyHome());
  const drawn = drawNext(t, one);
  const other = heldFor(await emptyHome());
  assert.ok(drawn());
  assert.ok(Math.abs(one - other) >= 16);
});

// Why: hooks run in the order they were added, so the stack and the programs of a live test stop after the home's own
// hooks. Another test that got the ports before that would meet them still in use, and the programs still write to the home.
test("the ports stay taken and the home stays there while a live test cleans up", async (t) => {
  let free: boolean | undefined;
  let homeIsThere: boolean | undefined;
  await t.test("a live test", async (live) => {
    const home = await emptyHome();
    live.after(async () => {
      free = await isFree(heldFor(home));
      homeIsThere = existsSync(home.user);
    });
  });
  assert.equal(free, false);
  assert.equal(homeIsThere, true);
});

// Why: a home holds a database's files and secrets. Left behind, each run would add another one, and no test would notice.
test("the home is gone once the process has ended", () => {
  const child = `
    import { existsSync } from "node:fs";
    import { emptyHome } from "./first-ticket-machine.ts";
    const { user } = await emptyHome();
    console.log(JSON.stringify([user, existsSync(user)]));
    process.exit();
  `;
  const [user, wasThere] = JSON.parse(
    execFileSync(process.execPath, ["--input-type=module", "--eval", child], {
      cwd: import.meta.dirname,
      encoding: "utf8",
      timeout: 30_000,
    }),
  );
  assert.equal(wasThere, true);
  assert.equal(existsSync(user), false);
});

// Why: a place that can't be used would be missing for the other live tests until this one ends.
test("a place with a port in use is given back", async (t) => {
  let place = 0;
  let release: Awaited<ReturnType<typeof bind>>;
  while (release === undefined) {
    place = randomInt(1_250, 2_048) * 16;
    if (await isFree(place)) release = await bind(place + 1);
  }
  t.after(release);
  const drawn = drawNext(t, place);
  await emptyHome();
  assert.ok(drawn());
  assert.ok(await isFree(place));
});
