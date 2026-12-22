import type {
  ContainerId,
  ContainerRuntime,
  ContainerRuntimeError,
  ContainerScope,
  ManagedItem,
  NetworkId,
  NetworkScope,
} from "@acharapakha/factory-ports/container-runtime";
import { identify, isSafeId, type Labels, labelScope } from "./ownership.ts";
import { invalid } from "./profile.ts";
import { connect, type DockerEngineOptions, io, type Outcome, ok } from "./transport.ts";

type Filter = Parameters<ContainerRuntime["listManaged"]>[0];
type Operations = Pick<ContainerRuntime, "listManaged" | "reapOrphans">;
interface Remove {
  container(id: string, scope: ContainerScope, expected: Labels): Promise<Outcome<void>>;
  network(id: string, scope: NetworkScope, expected: Labels): Promise<Outcome<void>>;
}
const kinds = {
  containers: ["sandbox", "resource"],
  networks: ["sandbox-network", "resource-network"],
};

export function inventory(options: DockerEngineOptions & { readonly instanceId: string }, remove: Remove): Operations {
  async function list(type: keyof typeof kinds, filter: Filter): Promise<Outcome<ManagedItem[]>> {
    const { projectId, kind } = filter ?? {};
    if (projectId !== undefined && !isSafeId(projectId)) return invalid("filter.projectId");
    if (kind !== undefined && !Object.values(kinds).flat().includes(kind)) return invalid("filter.kind");
    if (kind !== undefined && !kinds[type].includes(kind)) return ok([]);
    const wanted = {
      "factory.managed": "true",
      "factory.instance": options.instanceId,
      ...(projectId !== undefined && { "factory.project_id": projectId }),
      ...(kind !== undefined && { "factory.kind": kind }),
    };
    const connection = await connect(options);
    if (!connection.ok) return connection;
    const label = Object.entries(wanted).map(([key, value]) => `${key}=${value}`);
    const query = `filters=${encodeURIComponent(JSON.stringify({ label }))}`;
    const result =
      type === "containers"
        ? await connection.value.call("listContainers", "", "GET", `/containers/json?all=true&${query}`)
        : await connection.value.call("listNetworks", "", "GET", `/networks?${query}`);
    if (!result.ok) return result;
    if (!Array.isArray(result.value)) return io("invalid Docker list");
    const items: ManagedItem[] = [];
    for (const entry of result.value) {
      const item = identify(options.instanceId, entry, wanted);
      if (!item || !kinds[type].includes(item.scope.kind)) continue;
      const { id, name, scope, operationId, labels } = item;
      const created = labels["factory.created_at_ms"] ?? "";
      items.push({
        id,
        name,
        kind: scope.kind,
        projectId: scope.projectId,
        operationId,
        // Without a timestamp an object counts as newest, so it is never reaped.
        createdAtMs: /^\d{1,15}$/.test(created) ? Number(created) : Number.MAX_SAFE_INTEGER,
        labels,
      });
    }
    return ok(items);
  }

  const listManaged: Operations["listManaged"] = async (filter) => {
    const containers = await list("containers", filter);
    if (!containers.ok) return containers;
    const networks = await list("networks", filter);
    return networks.ok ? ok({ containers: containers.value, networks: networks.value }) : networks;
  };

  return {
    listManaged,
    async reapOrphans({ snapshotTakenAtMs, activeIds, confirmOrphan, filter }) {
      if (!Number.isSafeInteger(snapshotTakenAtMs)) return invalid("snapshotTakenAtMs");
      const found = await listManaged(filter);
      if (!found.ok) return found;
      const removedContainers: ContainerId[] = [];
      const removedNetworks: NetworkId[] = [];
      const skippedNewer: string[] = [];
      const skippedUnconfirmed: string[] = [];
      const failed: { id: string; error: ContainerRuntimeError }[] = [];
      // Containers first, since a network in use cannot be removed.
      for (const item of [...found.value.containers, ...found.value.networks]) {
        const { id, createdAtMs, labels } = item;
        if (activeIds.has(id)) continue;
        if (createdAtMs >= snapshotTakenAtMs) {
          skippedNewer.push(id);
          continue;
        }
        const expected = { ...labels };
        const scope = labelScope(expected);
        if (!scope) continue;
        let verdict: unknown;
        try {
          verdict = await confirmOrphan(item);
        } catch {
          verdict = "uncertain";
        }
        if (verdict !== "orphan") {
          skippedUnconfirmed.push(id);
          continue;
        }
        // Removal inspects the object again and refuses it unless it is still the one that was confirmed.
        const isContainer = scope.kind === "sandbox" || scope.kind === "resource";
        const removed = isContainer
          ? await remove.container(id, scope, expected)
          : await remove.network(id, scope, expected);
        if (!removed.ok) failed.push({ id, error: removed.error });
        else (isContainer ? removedContainers : removedNetworks).push(id);
      }
      return ok({ removedContainers, removedNetworks, skippedNewer, skippedUnconfirmed, failed });
    },
  };
}
