import assert from "node:assert/strict";
import { test } from "node:test";
import { planCapacity } from "../capacity.ts";

const GiB = 2 ** 30;

test("the scarcest of memory, processors and networks gives the number of agents", () => {
  for (const [memory, processors, places, limit] of [
    [14, 16, 6, "memory (14.0 GiB in Docker)"],
    [14, 5, 5, "processors"],
    [64, 32, 14, "networks"],
  ] as const)
    assert.deepEqual(planCapacity({ memory: memory * GiB, processors }), {
      places,
      message: `Room for ${places} agents, limited by ${limit}.`,
    });
});

test("a small machine and a missing reading both keep the minimum and say why", () => {
  const small = planCapacity({ memory: 4 * GiB, processors: 8 });
  assert.equal(small.places, 2);
  assert.match(small.message, /Room for 1 agent, .*2 work at once at least/);
  const unknown = planCapacity(undefined);
  assert.equal(unknown.places, 2);
  assert.match(unknown.message, /Could not read/);
});
