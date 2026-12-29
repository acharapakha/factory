import { describe, expect, it } from "bun:test";
import type { RunId } from "@acharapakha/factory-contracts/kernel";
import { rulesWithRoundHistory } from "../src/activities/index.ts";

describe("round history in assembly rules", () => {
  const ends = [
    { reason: "change_checks_failed", headRevision: "aaaaaaa111" },
    { reason: "local_fix", headRevision: "bbbbbbb222" },
    { reason: "ship_refused", headRevision: "ccccccc333" },
  ];
  const writer = { writer: true, rules: "Ordinary writer rules" };

  it("prepends the same thinking instructions on each assembly of round four", () => {
    const history = { count: 3, ends };
    const rules = rulesWithRoundHistory(writer, true, history);
    expect(rules).toStartWith(
      "This ticket has gone round 3 times.\n- change_checks_failed (aaaaaaa)\n- local_fix (bbbbbbb)\n- ship_refused (ccccccc)\n",
    );
    expect(rules).toContain("Before editing, find out why it keeps going round");
    expect(rules).toContain("choose exactly one");
    expect(rules).toContain("question tool");
    expect(rules).toEndWith(writer.rules);
    expect(rulesWithRoundHistory(writer, true, structuredClone(history))).toBe(rules);
  });

  it("uses the ordinary writer rules in round five", () => {
    expect(rulesWithRoundHistory(writer, true, { count: 4, ends: [...ends, { reason: "sent_back" }] })).toBe(
      writer.rules,
    );
  });

  it("uses the ordinary rules for a reviewer in a thinking round", () => {
    const reviewer = { rules: "Ordinary reviewer rules" };
    expect(rulesWithRoundHistory(reviewer, true, { count: 3, ends })).toBe(reviewer.rules);
  });

  it("keeps helper rules and offers the writer only steps available during the run", () => {
    const history = { count: 3, ends };
    const delegation = {
      variant: "helper",
      parentRunId: "run-1" as RunId,
      partIndex: 0,
      allowedPaths: ["src/main.ts"],
      startHead: "head",
    } satisfies NonNullable<Parameters<typeof rulesWithRoundHistory>[0]["delegation"]>;
    expect(rulesWithRoundHistory({ ...writer, delegation }, true, history)).toBe(writer.rules);
    const rules = rulesWithRoundHistory(writer, false, history);
    expect(rules).toContain("Try another approach");
    expect(rules).toContain("Do only the first small part");
    expect(rules).not.toContain("Ask the user");
  });
});
