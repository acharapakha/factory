const GiB = 2 ** 30;

export interface DockerRoom {
  readonly memory: number;
  readonly processors: number;
}

export function capacity({ memory, processors }: DockerRoom, projects: readonly string[]) {
  // Keep 2 GiB for the stack, proxy and helpers. An agent peaked at 1.8 GiB with tests running.
  const byMemory = Math.max(0, Math.floor((memory - 2 * GiB) / (2 * GiB)));
  const byProcessors = Math.floor(processors / 2);
  // Of Docker's usual 30 networks, keep nine for each of the local and test stacks.
  const total = Math.min(byMemory, byProcessors, 12);
  const limit = total === byMemory ? "memory" : total === byProcessors ? "processors" : "networks";
  const extra = Math.max(0, total - projects.length * 2);
  const places = new Map(projects.map((id, index) => [id, index === 0 ? 2 + extra : 2]));
  return { total, limit, places };
}

export function planCapacity(room: DockerRoom | undefined, projects: readonly { projectId: string; label: string }[]) {
  const ids = projects.map((p) => p.projectId);
  const plan = room && capacity(room, ids);
  const places = plan?.places ?? new Map(ids.map((id) => [id, 2]));
  const shares = projects.map(({ projectId, label }) => `${label} ${places.get(projectId)}`).join(", ");
  if (!room || !plan)
    return {
      places,
      message: `Could not read Docker's memory or processors, so each project gets 2 places: ${shares}.`,
    };
  const { total, limit } = plan;
  const detail = limit === "memory" ? ` (${(room.memory / GiB).toFixed(1)} GiB in Docker)` : "";
  const minimum = total < projects.length * 2 ? ", but the minimum of 2 per project exceeds that" : "";
  return {
    places,
    message: `Room for ${total} ${total === 1 ? "agent" : "agents"}, limited by ${limit}${detail}${minimum}: ${shares}.`,
  };
}
