import assert from "node:assert/strict";
import { test } from "node:test";
import { capacity, planCapacity } from "../capacity.ts";

const GiB = 2 ** 30;
const room = { memory: 14 * GiB, processors: 16 };

test("memory leaves six places and the first project gets the rest", () => {
  for (const shares of [[6], [4, 2], [2, 2, 2]]) {
    const ids = ["c", "a", "b"].slice(0, shares.length);
    const plan = capacity(room, ids);
    assert.equal(plan.total, 6);
    assert.equal(plan.limit, "memory");
    assert.deepEqual(
      ids.map((id) => plan.places.get(id)),
      shares,
    );
  }
});

test("each agent needs two processors and one network", () => {
  const processors = capacity({ ...room, processors: 7 }, ["first"]);
  assert.deepEqual([processors.total, processors.limit], [3, "processors"]);
  const networks = capacity({ memory: 64 * GiB, processors: 32 }, ["first"]);
  assert.deepEqual([networks.total, networks.limit], [12, "networks"]);
});

test("a small machine and a missing reading both keep the minimum and say why", () => {
  const projects = [
    { projectId: "a", label: "first" },
    { projectId: "b", label: "second" },
  ];
  const small = planCapacity({ memory: 4 * GiB, processors: 8 }, projects);
  assert.deepEqual([...small.places.values()], [2, 2]);
  assert.match(small.message, /Room for 1 agent.*minimum of 2/);
  const unknown = planCapacity(undefined, projects);
  assert.deepEqual(unknown.places, small.places);
  assert.match(unknown.message, /Could not read/);
});
