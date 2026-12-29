import { afterEach, describe, expect, it } from "bun:test";
import { closeCliFixtures } from "./cli-fixture.ts";
import { setup } from "./scenario.ts";

describe("delivery order", () => {
  afterEach(closeCliFixtures);

  // The project can have several finished changes. Keep the server's order, even when IDs sort differently.
  it("status shows the project's delivery turn and queue on one line", async () => {
    const { run } = await setup("delivery");
    const text = await run("status", "item-1");
    expect(text.status, text.stderr).toBe(0);
    expect(text.stdout).toMatch(
      /^Delivery turn held by item-1 in ship since 2026-01-02 03:04 UTC\. Next in order are item-3, item-2\.$/m,
    );
    const json = await run("status", "item-1", "--json");
    expect(JSON.parse(json.stdout).deliveryOrder.next.itemIds).toStrictEqual(["item-3", "item-2"]);
  });
});
