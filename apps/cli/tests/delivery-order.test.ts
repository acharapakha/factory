import assert from "node:assert/strict";
import { test } from "node:test";
import { setup } from "./terminal-fixture.ts";

// The project can have several finished changes. Keep the server's order, even when IDs sort differently.
test("status shows the project's delivery turn and queue on one line", async (t) => {
  const { run } = await setup(t, "delivery");
  const text = await run("status", "item-1");
  assert.equal(text.status, 0, text.stderr);
  assert.match(
    text.stdout,
    /^Delivery turn held by item-1 in ship since 2026-01-02 03:04 UTC\. Next in order are item-3, item-2\.$/m,
  );
  const json = await run("status", "item-1", "--json");
  assert.deepEqual(JSON.parse(json.stdout).deliveryOrder.next.itemIds, ["item-3", "item-2"]);
});
