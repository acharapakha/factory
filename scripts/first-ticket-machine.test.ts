import assert from "node:assert/strict";
import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { test } from "node:test";
import { emptyHome } from "./first-ticket-machine.ts";

// Why: the ports are bound minutes after they were chosen and again after each stop. Until then another live test on
// this machine found them free, too, and the API of one of the two ended at its start.
test("two live tests side by side never get the same ports", async (t) => {
  const { randomInt } = crypto;
  let draws = 0;
  // Both draw the same place at first.
  t.mock.method(crypto, "randomInt", (from: number, to: number) => (++draws <= 2 ? from + 7 : randomInt(from + 8, to)));
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  const [one, other] = [await emptyHome(t), await emptyHome(t)];
  assert.ok(draws >= 3);
  assert.ok(Math.abs(Number(one.env.FACTORY_PORT) - Number(other.env.FACTORY_PORT)) >= 10);
});
