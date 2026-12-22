// Lineage depth of spawned items, and the project's wait-for graph over item links and lease waits.
// Pure: the graph is passed in and the grown graph comes back.

import type { Id } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";

/** A spawn past the lineage limit. */
export interface DepthExceeded {
  readonly rejected: "depth_exceeded";
  readonly limit: number;
}

/**
 * The lineage depth of an item spawned by one at `parentDepth`. A human-created root is depth 0 and each
 * spawn adds one; references and dependency links add none, so they never come here.
 */
export function childLineageDepth(parentDepth: number, maxDepth: number): Result<number, DepthExceeded> {
  const depth = parentDepth + 1;
  return depth > maxDepth ? err({ rejected: "depth_exceeded", limit: maxDepth }) : ok(depth);
}

/** `waiter` cannot go on until `waitsOn` does. Nodes are the interpreter's keys: items and resources. */
export interface WaitForEdge {
  readonly waiter: Id;
  readonly waitsOn: Id;
}

/** The new edge would close a cycle; `cycle` runs from its waiter back to itself. */
export interface WaitCycle {
  readonly rejected: "wait_cycle";
  readonly cycle: readonly Id[];
}

/** Adds `edge` to the graph, or refuses it when `edge.waitsOn` already (transitively) waits on `edge.waiter`. */
export function addWaitForEdge(
  graph: readonly WaitForEdge[],
  edge: WaitForEdge,
): Result<readonly WaitForEdge[], WaitCycle> {
  const back = path(graph, edge.waitsOn, edge.waiter);
  return back === undefined ? ok([...graph, edge]) : err({ rejected: "wait_cycle", cycle: [edge.waiter, ...back] });
}

/** A path of nodes from `from` to `to` along the graph's edges, both ends included, or undefined. */
function path(graph: readonly WaitForEdge[], from: Id, to: Id): readonly Id[] | undefined {
  const cameFrom = new Map<Id, Id | null>([[from, null]]);
  const queue: Id[] = [from];
  for (let i = 0; i < queue.length; i += 1) {
    const node = queue[i];
    if (node === undefined) break;
    if (node === to) {
      const nodes: Id[] = [];
      for (let at: Id | null | undefined = node; typeof at === "string"; at = cameFrom.get(at)) nodes.unshift(at);
      return nodes;
    }
    for (const e of graph) {
      if (e.waiter === node && !cameFrom.has(e.waitsOn)) {
        cameFrom.set(e.waitsOn, node);
        queue.push(e.waitsOn);
      }
    }
  }
  return undefined;
}
