import { join } from "node:path";
import { read, replace } from "./private.ts";

export interface RecordedAgent {
  runId: string;
  generation: number;
  itemId: string;
  revision: number;
  ended: boolean;
  working: boolean;
  held: boolean;
}

type RecordedWorkflow = RecordedAgent & { workflow?: "open" | "closed" | "missing" };

export interface HostAgent {
  runId: string;
  assignmentId: string;
  generation: number;
  working: boolean;
  process?: { pid: number; startedAt: number; alive: boolean };
  containerId?: string;
  activityAt?: number;
}

export interface HostContainer {
  id: string;
  runId: string;
  assignmentId: string;
}

export interface AgentInventory {
  epoch: string;
  agents: readonly HostAgent[];
  containers: readonly HostContainer[];
}

export type AgentCorrection =
  | { kind: "lose"; run: RecordedAgent; agent: HostAgent; reason: "program gone" | "container gone" }
  | { kind: "cleanup"; agent: HostAgent; itemId?: string }
  | { kind: "release"; run: RecordedAgent }
  | { kind: "remove"; container: HostContainer };

export function compareAgents(
  recorded: readonly RecordedWorkflow[],
  host: AgentInventory | undefined,
  previous: ReadonlySet<string>,
): { seen: ReadonlySet<string>; corrections: AgentCorrection[] } {
  const seen = new Set<string>();
  const corrections: AgentCorrection[] = [];
  if (!host) return { seen, corrections };
  const { epoch } = host;
  function confirm(key: string, action: AgentCorrection) {
    key = JSON.stringify([epoch, key]);
    seen.add(key);
    if (previous.has(key)) corrections.push(action);
  }
  const known = new Map(recorded.map((run) => [run.runId, run]));
  const agents = new Map(host.agents.map((agent) => [agent.runId, agent]));
  const boxes = new Set(host.containers.map(({ id }) => id));
  for (const run of recorded) {
    const agent = agents.get(run.runId);
    const key = `${run.runId}/${run.generation}/${run.revision}`;
    if (run.workflow === "closed" || run.workflow === "missing") {
      if (agent || !run.ended || run.held) {
        const action = agent
          ? ({ kind: "cleanup", agent, itemId: run.itemId } as const)
          : ({ kind: "release", run } as const);
        confirm(`${key}/workflow ${run.workflow}`, action);
      }
    } else if (
      run.workflow === "open" &&
      !run.ended &&
      run.working &&
      agent?.working &&
      agent.generation === run.generation
    ) {
      const reason =
        agent.process?.alive === false
          ? "program gone"
          : agent.containerId && !boxes.has(agent.containerId)
            ? "container gone"
            : undefined;
      if (reason) {
        const process = agent.process;
        const identity = reason === "container gone" ? agent.containerId : [process?.pid, process?.startedAt];
        confirm(JSON.stringify([key, reason, identity]), { kind: "lose", run, agent, reason });
      }
    }
  }
  for (const agent of host.agents) {
    if (!known.has(agent.runId)) confirm(`agent/${agent.runId}/${agent.generation}`, { kind: "cleanup", agent });
  }
  for (const container of host.containers) {
    const run = known.get(container.runId);
    if ((!run || run.workflow === "closed" || run.workflow === "missing") && !agents.has(container.runId))
      confirm(`container/${container.id}/${container.runId}`, { kind: "remove", container });
  }
  return { seen, corrections };
}

export function agentFiles(root: string) {
  function file<T>(name: string) {
    const path = join(root, name);
    return {
      async read(): Promise<T | undefined> {
        const found = await read(path);
        return found === undefined ? undefined : JSON.parse(found);
      },
      write: (data: T) => replace(path, JSON.stringify(data)),
    };
  }
  return {
    inventory: file<AgentInventory & { observedAt: number }>("agents.json"),
    orders: file<{ epoch: string; observedAt: number; corrections: readonly AgentCorrection[] }>("agent-orders.json"),
  };
}
