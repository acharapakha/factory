import { describe, expect, it } from "bun:test";
import { planCapacity } from "../capacity.ts";

const GiB = 2 ** 30;

describe("capacity", () => {
  // A single exhausted resource limits how many agents can run safely.
  it("the scarcest of memory, processors and networks gives the number of agents", () => {
    for (const [memory, processors, places, limit] of [
      [14, 16, 6, "memory (14.0 GiB in Docker)"],
      [14, 5, 5, "processors"],
      [64, 32, 14, "networks"],
    ] as const)
      expect(planCapacity({ memory: memory * GiB, processors })).toStrictEqual({
        places,
        message: `Room for ${places} agents, limited by ${limit}.`,
      });
  });

  // Incomplete measurements must not lead to an oversized start.
  it("a small machine and a missing reading both keep the minimum and say why", () => {
    const small = planCapacity({ memory: 4 * GiB, processors: 8 });
    expect(small.places).toBe(2);
    expect(small.message).toMatch(/Room for 1 agent, .*2 work at once at least/);
    const unknown = planCapacity(undefined);
    expect(unknown.places).toBe(2);
    expect(unknown.message).toMatch(/Could not read/);
  });
});
