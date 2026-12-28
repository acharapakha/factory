const GiB = 2 ** 30;

export interface DockerRoom {
  readonly memory: number;
  readonly processors: number;
}

export function capacity({ memory, processors }: DockerRoom, projects: readonly string[]) {
  // Keep 2 GiB for the stack, proxy and helpers. With tests running one agent peaked at 2 GiB, and six
  // together at 3.4 GiB.
  const byMemory = Math.max(0, Math.floor((memory - 2 * GiB) / (2 * GiB)));
  // An agent mostly waits for its model. Six busy ones, some of them running tests, used 0.8
  // processors each on average.
  const byProcessors = processors;
  // Docker has room for about 30 networks. Its own bridge takes one, the local stack nine and each agent one.
  // Six stay free for test stacks, which take one each, and for what an interrupted run left behind.
  const byNetworks = 30 - 1 - 9 - 6;
  const total = Math.min(byMemory, byProcessors, byNetworks);
  const limit = total === byMemory ? "memory" : total === byProcessors ? "processors" : "networks";
  // The projects after the first share a quarter, but each gets at least two. The first gets the rest, at least two.
  const others = projects.length - 1;
  const share = Math.max(2, Math.floor(total / 4 / Math.max(1, others)));
  const first = Math.max(2, total - others * share);
  const places = new Map(projects.map((id, index) => [id, index === 0 ? first : share]));
  return { total, limit, places };
}

/** `kept` are the places of projects with open tickets. Setup can't change them, so the others get at most the rest. */
export function planCapacity(
  room: DockerRoom | undefined,
  projects: readonly { projectId: string; label: string }[],
  kept: ReadonlyMap<string, number> = new Map(),
) {
  const ids = projects.map((p) => p.projectId);
  const plan = room && capacity(room, ids);
  /** What each project gets as soon as none has open tickets. */
  const wanted = plan?.places ?? new Map(ids.map((id) => [id, 2]));
  const places = new Map(ids.filter((id) => kept.has(id)).map((id) => [id, kept.get(id) ?? 2]));
  const sum = () => [...places.values()].reduce((all, count) => all + count, 0);
  const changing = ids.filter((id) => !kept.has(id));
  for (const [index, id] of changing.entries()) {
    const later = 2 * (changing.length - index - 1);
    places.set(id, Math.max(2, Math.min(wanted.get(id) ?? 2, (plan?.total ?? 0) - sum() - later)));
  }
  const shares = projects.map(({ projectId, label }) => `${label} ${places.get(projectId)}`).join(", ");
  if (!room || !plan)
    return {
      places,
      wanted,
      message: `Could not read Docker's memory or processors, so each project gets 2 places: ${shares}.`,
    };
  const { total, limit } = plan;
  const detail = limit === "memory" ? ` (${(room.memory / GiB).toFixed(1)} GiB in Docker)` : "";
  const reasons = `the minimum of 2 per project${kept.size ? " and the places of open tickets" : ""}`;
  const minimum = sum() > total ? `, but ${reasons} exceed${kept.size ? "" : "s"} that` : "";
  return {
    places,
    wanted,
    message: `Room for ${total} ${total === 1 ? "agent" : "agents"}, limited by ${limit}${detail}${minimum}: ${shares}.`,
  };
}
