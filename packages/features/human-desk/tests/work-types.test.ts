// The desk counts how often a change went back, and the work type says how often it may. Neither imports the other.
import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { validateWorkTypePackEntry } from "@acharapakha/factory-contracts";
import { MAX_RETURNS } from "@acharapakha/factory-domain/policy";
import { parse } from "yaml";

describe("work types", () => {
  // Why: the desk counts by the policy and the workflow by the work type. Were they to differ, the owner would be
  // offered a way back that ends the ticket.
  it("a work type that takes a change back does so as often as the desk allows", () => {
    const folder = new URL("../../../packs/pack-ticket/work-types/", import.meta.url);
    const caps = readdirSync(folder).flatMap((name) => {
      const entry: unknown = parse(readFileSync(new URL(name, folder), "utf8"));
      if (!validateWorkTypePackEntry(entry)) expect.unreachable(name);
      return entry.definition.edges.filter(({ onOutcome }) => onOutcome === "sent_back").map(({ cap }) => cap);
    });
    expect(caps).toStrictEqual([MAX_RETURNS, MAX_RETURNS]);
  });
});
