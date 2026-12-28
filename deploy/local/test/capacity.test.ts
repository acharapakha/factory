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

test("each agent needs one processor and one network", () => {
  const processors = capacity({ ...room, processors: 5 }, ["first"]);
  assert.deepEqual([processors.total, processors.limit], [5, "processors"]);
  const networks = capacity({ memory: 64 * GiB, processors: 32 }, ["first"]);
  assert.deepEqual([networks.total, networks.limit], [14, "networks"]);
});

// Why: on a larger machine two places are too few for the second project.
test("the projects after the first share a quarter of the places", () => {
  const large = { memory: 28 * GiB, processors: 16 };
  for (const shares of [[13], [10, 3], [9, 2, 2]]) {
    const ids = ["c", "a", "b"].slice(0, shares.length);
    assert.deepEqual([...capacity(large, ids).places.values()], shares);
  }
  assert.deepEqual([...capacity({ ...large, memory: 30 * GiB }, ["a", "b"]).places.values()], [11, 3]);
});

// Why: setup can't lower a project with open tickets, and the machine must not carry more agents than planned.
test("the places add up to the total also while a project keeps its own", () => {
  const large = { memory: 28 * GiB, processors: 16 };
  const projects = ["a", "b"].map((projectId) => ({ projectId, label: projectId }));
  const plan = (kept: Record<string, number>) => {
    const { places, message } = planCapacity(large, projects, new Map(Object.entries(kept)));
    return [places.get("a"), places.get("b"), message.includes("exceed")];
  };
  assert.deepEqual(plan({ a: 4 }), [4, 3, false]);
  assert.deepEqual(plan({ b: 6 }), [7, 6, false]);
  assert.deepEqual(plan({ a: 11 }), [11, 2, false]);
  // The second project still gets its minimum, and the message says so.
  assert.deepEqual(plan({ a: 13 }), [13, 2, true]);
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
