// The ticket packs must allow every return the desk offers.
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { validateWorkTypePackEntry } from "@acharapakha/factory-contracts";
import { parse } from "yaml";

describe("work types", () => {
  // Why: the desk counts by the policy and the workflow by the work type. Were they to differ, the owner would be
  // offered a way back that ends the ticket.
  it("a work type that takes a change back does so as often as the desk allows", () => {
    const folder = new URL("../../../packs/pack-ticket/work-types/", import.meta.url);
    const routes = readdirSync(folder).flatMap((name) => {
      const entry: unknown = parse(readFileSync(new URL(name, folder), "utf8"));
      if (!validateWorkTypePackEntry(entry)) expect.unreachable(name);
      return entry.definition.edges
        .filter(({ onOutcome }) => onOutcome === "sent_back")
        .map((edge) => ({
          ...edge,
          maxTransitions: entry.definition.limits.maxTransitions,
        }));
    });
    expect(routes).toHaveLength(2);
    for (const route of routes) {
      expect(route).toMatchObject({
        to: { variant: "stage", stageId: "implement" },
        maxTransitions: Number.MAX_SAFE_INTEGER,
      });
      expect(route).not.toHaveProperty("cap");
      expect(route).not.toHaveProperty("onCap");
    }
  });
});
