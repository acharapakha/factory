import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { keepReady } from "@acharapakha/factory-platform-db";

const login = { host: "", port: 1, database: "", password: { revealText: () => "" } };

// Why: a service that waits for ever without its database looks alive and does nothing. One that stops at the first
// dropped connection would not outlive a restart of the database.
test("a short loss is repaired, and a loss of a minute is reported once", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"] });
  let back = true;
  let lost = 0;
  const ready = {
    open: true,
    async selfCheck() {
      ready.open = back;
      return back;
    },
  };
  const stop = keepReady(ready, login, () => lost++);
  t.after(stop);
  ready.open = false;
  t.mock.timers.tick(5_000);
  assert.equal(ready.open, true);
  await setImmediate();

  back = false;
  ready.open = false;
  t.mock.timers.tick(60_000);
  assert.equal(lost, 0);
  t.mock.timers.tick(120_000);
  assert.equal(lost, 1);
});
