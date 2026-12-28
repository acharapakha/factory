import assert from "node:assert/strict";
import { test } from "node:test";
import { answerFromReview } from "../src/activities/index.ts";

// An opted-out project never starts a read. Doubt must never reach the write.
test("off or uncertain leaves the request alone", async () => {
  let reads = 0;
  let writes = 0;
  const eligible = async () => {
    reads++;
    return false;
  };
  const store = async () => {
    writes++;
  };
  for (const deps of [{}, { reviewApproval: false }, { reviewApproval: true }])
    await answerFromReview(deps, "gate", eligible, store);
  assert.deepEqual([reads, writes], [1, 0]);
});

// The approval already exists. Failing the activity here would end the ship stage.
test("a read or write failure is reported and the request still succeeds", async () => {
  const reports: string[] = [];
  const deps = { reviewApproval: true, report: (line: string) => reports.push(line) };
  const fail = async () => {
    throw new Error("unavailable");
  };
  await answerFromReview(deps, "gate", fail, fail);
  await answerFromReview(deps, "gate", async () => true, fail);
  assert.equal(reports.length, 2);
  for (const line of reports) assert.match(line, /gate/);
});

// A crashed request may come back while still pending. Once answered, it must stay answered.
test("a pending repeat can store a yes once", async () => {
  let writes = 0;
  const request = () =>
    answerFromReview(
      { reviewApproval: true },
      "gate",
      async () => writes === 0,
      async () => {
        writes++;
      },
    );
  await request();
  assert.equal(writes, 1);
  await request();
  assert.equal(writes, 1);
});
