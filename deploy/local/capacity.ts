const GiB = 2 ** 30;

export interface DockerRoom {
  readonly memory: number;
  readonly processors: number;
}

/** How many agents work at once. All projects share these places. */
export function planCapacity(room: DockerRoom | undefined) {
  if (!room) return { places: 2, message: "Could not read Docker's memory or processors, so 2 agents work at once." };
  const { memory, processors } = room;
  // Keep 2 GiB for the stack, proxy and helpers. With tests running one agent peaked at 2.4 GiB, and ten
  // together at 4.7 GiB, because their peaks seldom meet.
  const byMemory = Math.max(0, Math.floor((memory - 2 * GiB) / (2 * GiB)));
  // An agent mostly waits for its model. Six busy ones, some of them running tests, used 0.8
  // processors each on average.
  const byProcessors = processors;
  // Docker has room for about 30 networks. Its own bridge takes one, the local stack nine and each agent one.
  // Six stay free for test stacks, which take one each, and for what an interrupted run left behind.
  const byNetworks = 30 - 1 - 9 - 6;
  const total = Math.min(byMemory, byProcessors, byNetworks);
  const limit = total === byMemory ? "memory" : total === byProcessors ? "processors" : "networks";
  const places = Math.max(2, total);
  const detail = limit === "memory" ? ` (${(memory / GiB).toFixed(1)} GiB in Docker)` : "";
  const minimum = total < places ? `, but ${places} work at once at least` : "";
  return {
    places,
    message: `Room for ${total} ${total === 1 ? "agent" : "agents"}, limited by ${limit}${detail}${minimum}.`,
  };
}
