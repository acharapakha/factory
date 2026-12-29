import { describe, expect, it } from "bun:test";
import { answerFromReview } from "../src/activities/index.ts";

describe("review yes", () => {
  // An opted-out project never starts a read. Doubt must never reach the write.
  it("off or uncertain leaves the request alone", async () => {
    let reads = 0;
    let writes = 0;
    const eligible = async () => {
      reads++;
      return false;
    };
    const store = async () => {
      writes++;
    };
    for (const deps of [{}, { reviewApproval: false as const }, { reviewApproval: { criticalPaths: [] } }])
      await answerFromReview(deps, "gate", eligible, store);
    expect([reads, writes]).toStrictEqual([1, 0]);
  });

  // The approval already exists. Failing the activity here would end the ship stage.
  it("a read or write failure is reported and the request still succeeds", async () => {
    const reports: string[] = [];
    const deps = { reviewApproval: { criticalPaths: [] }, report: (line: string) => reports.push(line) };
    const fail = async () => {
      throw new Error("unavailable");
    };
    await answerFromReview(deps, "gate", fail, fail);
    await answerFromReview(deps, "gate", async () => true, fail);
    expect(reports.length).toBe(2);
    for (const line of reports) expect(line).toMatch(/gate/);
  });
});
