import {
  type ContainerRuntime,
  type NetworkAttachmentTarget,
  type NetworkScope,
  type NetworkSpec,
  transitionNetwork,
} from "@acharapakha/factory-ports/container-runtime";
import { isolated, isolatedModes } from "./health.ts";
import {
  carries,
  isEngineId,
  isSafeId,
  type Labels,
  labelScope,
  objectName,
  ownedContainer,
  ownedNetwork,
  type Raw,
  readLabels,
  scopeLabels,
} from "./ownership.ts";
import { digest, invalid } from "./profile.ts";
import { attachedNetworks } from "./readback.ts";
import { type Client, connect, type DockerEngineOptions, fail, io, type Outcome, ok, record } from "./transport.ts";

export interface NetworkOptions extends DockerEngineOptions {
  readonly instanceId: string;
  readonly now?: () => number;
  /** The one container outside this connector that may join sandbox networks. */
  readonly proxyContainerId?: string;
}

type Operations = Pick<
  ContainerRuntime,
  "createNetwork" | "reconcileNetwork" | "inspectNetwork" | "connectNetwork" | "disconnectNetwork" | "removeNetwork"
>;

interface Network {
  readonly client: Client;
  readonly id: string;
  readonly name: string;
  readonly scope: NetworkScope;
  readonly raw: Raw;
}

const networkScope = (labels: Labels): NetworkScope | undefined => {
  const scope = labelScope(labels);
  return scope?.kind === "sandbox-network" || scope?.kind === "resource-network" ? scope : undefined;
};
/** The labels of every container this connector could have attached to a network of this scope. */
const memberLabels = (instance: string, scope: NetworkScope): Labels => ({
  "factory.managed": "true",
  "factory.instance": instance,
  "factory.kind": scope.kind === "sandbox-network" ? "sandbox" : "resource",
  "factory.project_id": scope.projectId,
  ...(scope.kind === "sandbox-network" && { "factory.run_id": scope.runId }),
});
const joined = (raw: Raw, { id, name }: Pick<Network, "id" | "name">) =>
  attachedNetworks(raw).some(([key, net]) => (net.NetworkID ? net.NetworkID === id : key === name));
const unsupported = () =>
  fail({ kind: "unsupported", capability: "isolatedGateway", reason: "bridge isolation could not be verified" });

export function networks(options: NetworkOptions) {
  const { instanceId, proxyContainerId, now = Date.now } = options;

  async function owned(id: string, input: NetworkScope): Promise<Outcome<Network>> {
    const labels = scopeLabels(instanceId, input);
    if (!labels.ok) return labels;
    const scope = networkScope(labels.value);
    if (!scope) return invalid("scope");
    const connection = await connect(options);
    if (!connection.ok) return connection;
    const client = connection.value;
    const net = await ownedNetwork(client, instanceId, id, scope);
    if (!net.ok) return net;
    const { Name } = net.value;
    return typeof Name === "string" ? ok({ client, id, name: Name, scope, raw: net.value }) : io("invalid network");
  }

  /** Check the target against the network, then check that the daemon agrees about its owner. */
  async function target(net: Network, input: NetworkAttachmentTarget): Promise<Outcome<string>> {
    let wanted: NetworkAttachmentTarget;
    try {
      wanted = structuredClone(input);
    } catch {
      return invalid("target");
    }
    const { id, name, scope } = net;
    const labels = readLabels(net.raw.Labels);
    const allowed = transitionNetwork(
      {
        status: "active",
        operationId: labels["factory.operation_id"] ?? "",
        handle: { id, name, scope },
        ...(proxyContainerId !== undefined && scope.kind === "sandbox-network" && { proxyContainerId }),
      },
      { type: "connect", target: wanted },
    );
    if (!allowed.ok) return allowed;
    if (wanted.role === "proxy") return ok(wanted.containerId);
    const container = await ownedContainer(net.client, instanceId, wanted.containerId, wanted.scope);
    return container.ok ? ok(wanted.containerId) : container;
  }

  /** Attach or detach, then read it back. The daemon reports an already settled request as an error. */
  async function attach(net: Network, containerId: string, present: boolean, force = false): Promise<Outcome<void>> {
    const { client, id } = net;
    const reply = present
      ? await client.call("connectNetwork", id, "POST", `/networks/${id}/connect`, { Container: containerId })
      : await client.call("disconnectNetwork", id, "POST", `/networks/${id}/disconnect`, {
          Container: containerId,
          Force: force,
        });
    const seen = await client.call("inspectContainer", containerId, "GET", `/containers/${containerId}/json`);
    if (!seen.ok) return seen;
    if (record(seen.value) && joined(seen.value, net) === present) {
      const settled = reply.ok || (reply.error.kind === "io" && reply.error.statusCode === (present ? 403 : 500));
      if (settled) return ok(undefined);
    }
    return reply.ok ? fail({ kind: "readback_mismatch", id: containerId, field: "Networks" }) : reply;
  }

  /**
   * Everything attached, running or not. The network filter misses a container that was never started,
   * so the scope's own containers are listed as well.
   */
  async function attached({ client, id, name, scope }: Network): Promise<Outcome<Map<string, Labels>>> {
    const label = Object.entries(memberLabels(instanceId, scope)).map(([key, value]) => `${key}=${value}`);
    const found = new Map<string, Labels>();
    for (const filters of [{ network: [id] }, { label }]) {
      const query = encodeURIComponent(JSON.stringify(filters));
      const result = await client.call("listContainers", "", "GET", `/containers/json?all=true&filters=${query}`);
      if (!result.ok) return result;
      if (!Array.isArray(result.value)) return io("invalid container list");
      for (const item of result.value) {
        if (!record(item) || typeof item.Id !== "string") return io("invalid container list");
        if ("network" in filters || joined(item, { id, name })) found.set(item.Id, readLabels(item.Labels));
      }
    }
    return ok(found);
  }

  /** Remove a network once nothing but the containers that `mayDetach` accepts is attached to it. */
  async function removeWhenFree(
    net: Network,
    mayDetach: (id: string, labels: Labels) => boolean,
  ): Promise<Outcome<void>> {
    const { client, id } = net;
    const found = await attached(net);
    if (!found.ok) return found;
    const all = [...found.value];
    if (!all.every(([container, labels]) => mayDetach(container, labels))) return fail({ kind: "network_in_use", id });
    for (const [container] of all) {
      const detached = await attach(net, container, false, true);
      if (!detached.ok) return detached;
    }
    const removed = await client.call("removeNetwork", id, "DELETE", `/networks/${id}`);
    return removed.ok ? ok(undefined) : removed;
  }
  const isProxy = (net: Network, id: string) => net.scope.kind === "sandbox-network" && id === proxyContainerId;

  const operations: Operations = {
    async createNetwork(input) {
      let spec: NetworkSpec;
      try {
        spec = structuredClone(input);
      } catch {
        return invalid("spec");
      }
      const checked = transitionNetwork({ status: "absent" }, { type: "create", spec });
      if (!checked.ok) return checked;
      const { scope, operationId } = spec;
      const owner = scopeLabels(instanceId, scope);
      if (!owner.ok) return owner;
      const labels = {
        ...owner.value,
        "factory.operation_id": operationId,
        "factory.spec_digest": digest(spec),
        "factory.created_at_ms": String(now()),
      };
      const name = objectName(owner.value);
      const connection = await connect(options);
      if (!connection.ok) return connection;
      const client = connection.value;
      const sandbox = scope.kind === "sandbox-network";
      const reply = await client.call("createNetwork", name, "POST", "/networks/create", {
        Name: name,
        Driver: "bridge",
        Internal: sandbox,
        Options: sandbox ? isolatedModes : {},
        Labels: labels,
      });
      if (!reply.ok) return reply;
      if (!record(reply.value) || !isEngineId(reply.value.Id)) return io("invalid network ID");
      const id = reply.value.Id;
      const net = await ownedNetwork(client, instanceId, id, scope);
      if (net.ok && carries(net.value.Labels, labels) && (!sandbox || isolated(net.value)))
        return ok({ id, name, scope });
      const removed = await client.call("removeNetwork", id, "DELETE", `/networks/${id}`);
      if (!removed.ok) return removed;
      if (!net.ok && net.error.kind !== "policy_violation") return net;
      return net.ok && carries(net.value.Labels, labels)
        ? unsupported()
        : fail({ kind: "readback_mismatch", id, field: "Labels" });
    },

    async reconcileNetwork(operationId, input) {
      const labels = scopeLabels(instanceId, input);
      if (!labels.ok) return labels;
      const scope = networkScope(labels.value);
      if (!scope) return invalid("scope");
      if (!isSafeId(operationId)) return invalid("operationId");
      const connection = await connect(options);
      if (!connection.ok) return connection;
      const name = objectName(labels.value);
      const result = await connection.value.call("inspectNetwork", name, "GET", `/networks/${name}`);
      if (!result.ok) return result.error.kind === "not_found" ? ok(null) : result;
      const net = result.value;
      if (!record(net) || !isEngineId(net.Id)) return io("invalid network");
      // The digest covers the whole request, which is only this scope and operation.
      const expected = {
        ...labels.value,
        "factory.operation_id": operationId,
        "factory.spec_digest": digest({ operationId, scope }),
      };
      if (net.Name !== name || !carries(net.Labels, expected))
        return fail({ kind: "conflict", resource: "network", name });
      return scope.kind === "sandbox-network" && !isolated(net) ? unsupported() : ok({ id: net.Id, name, scope });
    },

    async inspectNetwork(id, scope) {
      const net = await owned(id, scope);
      if (!net.ok) return net;
      const { raw, name } = net.value;
      const endpoints = Object.entries(record(raw.Containers) ? raw.Containers : {}).map(([containerId, endpoint]) => {
        const address = record(endpoint) && typeof endpoint.IPv4Address === "string" ? endpoint.IPv4Address : "";
        return { containerId, ipv4: address.split("/")[0] || null };
      });
      return ok({
        id,
        name,
        internal: raw.Internal === true,
        isolatedGateway: isolated(raw),
        endpoints,
        labels: readLabels(raw.Labels),
      });
    },

    async connectNetwork(id, scope, input) {
      const net = await owned(id, scope);
      if (!net.ok) return net;
      const container = await target(net.value, input);
      if (!container.ok) return container;
      if (net.value.scope.kind === "sandbox-network" && !isolated(net.value.raw)) return unsupported();
      return attach(net.value, container.value, true);
    },

    async disconnectNetwork(id, scope, input, opts) {
      const net = await owned(id, scope);
      if (!net.ok) return net;
      const container = await target(net.value, input);
      return container.ok ? attach(net.value, container.value, false, opts?.force === true) : container;
    },

    async removeNetwork(id, scope, opts) {
      const net = await owned(id, scope);
      if (!net.ok) return net;
      const mine = memberLabels(instanceId, net.value.scope);
      return removeWhenFree(
        net.value,
        (container, labels) => opts?.force === true && (isProxy(net.value, container) || carries(labels, mine)),
      );
    },
  };

  /** Remove an orphan without cutting off any container that was kept. */
  async function reapNetwork(id: string, scope: NetworkScope): Promise<Outcome<void>> {
    const net = await owned(id, scope);
    return net.ok ? removeWhenFree(net.value, (container) => isProxy(net.value, container)) : net;
  }
  return { ...operations, reapNetwork };
}
