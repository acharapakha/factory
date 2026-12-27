import { rm } from "node:fs/promises";
import { join } from "node:path";
import { type AssemblyReceipt, validateAssemblyReceipt } from "@acharapakha/factory-contracts";
import {
  type SessionPreparationEventType,
  type SessionPreparationTag,
  sessionPreparationStep,
} from "@acharapakha/factory-domain/runs";
import type { NetworkHandle, SandboxCreateSpec } from "@acharapakha/factory-ports/container-runtime";
import type { SessionHostOptions } from "./bindings.ts";
import { hash, read, replace, requireHost, take } from "./private.ts";
import { publish } from "./proxy.ts";
import { EMPTY_FOLDERS } from "./workspace-tools/empty.ts";
import { emptyRunFolders, type WorkspaceToolsServer } from "./workspace-tools/index.ts";

interface Plan {
  receipt: AssemblyReceipt;
  workspace: SandboxCreateSpec["workspace"];
  image: string;
  proxyHash?: string;
  /** `started`: some may exist and nothing of the agent is in them. `made`: a container may have used them. */
  folders?: "started" | "made";
}
export function attemptPath(root: string, { runId, attemptId, generation }: AssemblyReceipt) {
  return join(root, `${hash(JSON.stringify([runId, attemptId, generation]))}.attempt`);
}
export class Resources {
  readonly host: SessionHostOptions;
  readonly plan: Plan;
  readonly scope: SandboxCreateSpec["scope"];
  readonly operationId: string;
  network?: NetworkHandle;
  containerId?: string;
  tools?: WorkspaceToolsServer;
  state: SessionPreparationTag = "preparing";
  readonly errors: string[] = [];
  private readonly redactions = new DisposableStack();
  private tracing: SessionHostOptions["tracing"];
  trace<T>(action: (tracing: NonNullable<SessionHostOptions["tracing"]>) => T) {
    try {
      if (this.tracing) return action(this.tracing);
    } catch {
      // A missed registration must also prevent the span.
      this.tracing = undefined;
    }
  }
  protect(...values: string[]) {
    const release = this.trace((tracing) => tracing.protect(...values));
    if (release) this.redactions.defer(release);
  }
  constructor(host: SessionHostOptions, plan: Plan) {
    this.host = host;
    this.tracing = host.tracing;
    this.plan = plan;
    const { projectId, runId, assignmentId, attemptId, generation } = plan.receipt;
    this.scope = { kind: "sandbox", projectId, runId, assignmentId };
    this.operationId = hash(JSON.stringify([projectId, runId, assignmentId, attemptId, generation])).slice(7);
  }
  move(event: SessionPreparationEventType) {
    const next = sessionPreparationStep(this.state, event, () => false);
    requireHost(next, "invalid_transition");
    this.state = next.to;
  }
  get base() {
    const { scope, operationId, plan } = this;
    const { provider } = plan.receipt;
    requireHost(provider === "claude" || provider === "codex", "provider_unsupported");
    return {
      operationId,
      scope,
      workspace: plan.workspace,
      image: plan.image,
      provider,
      profileClass: "sandbox-base",
    } as const;
  }
  /** Only an attempt without a token can be prepared again. */
  issued() {
    return replace(attemptPath(this.host.root, this.plan.receipt), "issued");
  }
  save() {
    return replace(join(this.host.root, "active.json"), JSON.stringify(this.plan));
  }
  async folders(state: NonNullable<Plan["folders"]>) {
    this.plan.folders = state;
    await this.save();
  }
  async step(code: string, action: () => Promise<void>) {
    try {
      await action();
    } catch {
      this.errors.push(code);
      try {
        this.host.report(code);
      } catch {
        /* The final failure also lists every step. */
      }
    }
  }
  async closeTools() {
    const tools = this.tools;
    if (tools) {
      await this.step("tools_close_failed", async () => {
        take(await tools.close(), "container_not_stopped");
      });
      delete this.tools;
    }
  }
  async cleanup(restarting = false) {
    const { host, scope, plan } = this;
    const { containers, root } = host;
    try {
      this.redactions.dispose();
    } catch {
      // Redaction cleanup cannot prevent sandbox cleanup.
    }
    this.move("cleanup");
    await this.closeTools();
    // A failed create may have reached the engine. A restarted worker has no handles.
    if (!this.network || !this.containerId)
      await this.step("inventory_failed", async () => {
        const items = take(await containers.listManaged({ projectId: scope.projectId }), "inventory_failed");
        const found = items.containers.find(
          (i) => i.kind === "sandbox" && [this.operationId, EMPTY_FOLDERS].includes(i.operationId),
        );
        if (found) this.containerId = found.id;
        const net = items.networks.find((i) => i.kind === "sandbox-network" && i.operationId === this.operationId);
        if (net)
          this.network = {
            id: net.id,
            name: net.name,
            scope: { kind: "sandbox-network", runId: scope.runId, projectId: scope.projectId },
          };
      });
    // The folders can hold what only the sandbox user can delete. Its container needs a network, and something else may
    // have removed the run's own one since the crash. Only an inventory that was read can say so.
    if (restarting && !this.network && plan.folders === "made" && !this.errors.includes("inventory_failed"))
      await this.step("network_failed", async () => {
        const owner = { kind: "sandbox-network", projectId: scope.projectId, runId: scope.runId } as const;
        const made = await containers.createNetwork({ operationId: this.operationId, scope: owner });
        this.network = take(made, "network_failed");
      });
    const { containerId, network } = this;
    if (containerId)
      await this.step("container_remove_failed", async () => {
        take(await containers.remove(containerId, scope, { force: true }), "remove_failed");
      });
    /** The agent may have used the folders. They stay "made" until they are empty. */
    const used = plan.folders === "made" && (containerId !== undefined || restarting);
    if (network && used)
      await this.step("empty_folders_failed", async () => {
        take(await emptyRunFolders(containers, { ...this.base, networkId: network.id }), "empty_failed");
        // A next try has nothing left to empty, and may find the folders gone.
        await this.folders("started");
      });
    const key = plan.proxyHash;
    if (key) await this.step("proxy_revoke_failed", () => publish(host, key));
    if (network) {
      const proxy = host.proxy;
      if (key && proxy)
        await this.step("proxy_disconnect_failed", async () => {
          take(
            await containers.disconnectNetwork(
              network.id,
              network.scope,
              { role: "proxy", containerId: proxy.containerId },
              { force: true },
            ),
            "disconnect_failed",
          );
        });
      // The next try to empty the folders needs the network.
      if (!["container_remove_failed", "empty_folders_failed"].some((code) => this.errors.includes(code)))
        await this.step("network_remove_failed", async () => {
          take(await containers.removeNetwork(network.id, network.scope, { force: true }), "network_failed");
        });
    }
    // The host could delete some of the folders and fail on a private one. The next try then couldn't mount them.
    if (plan.folders && !(used && plan.folders === "made"))
      await this.step("workspace_remove_failed", async () => {
        take(await host.workspace.remove(scope), "workspace_failed");
        // Folders that are gone can't be mounted, so a next try must not empty them.
        delete plan.folders;
        if (this.errors.length) await this.save();
      });
    await this.step("run_folder_failed", () => rm(join(root, "turns"), { force: true, recursive: true }));
    if (!this.errors.length)
      await this.step("cleanup_marker_failed", () => rm(join(root, "active.json"), { force: true }));
    if (!this.errors.length) this.move("remove");
    return this.errors;
  }
}

function validPlan(p: unknown): p is Plan {
  return (
    !!p &&
    typeof p === "object" &&
    "receipt" in p &&
    validateAssemblyReceipt(p.receipt) &&
    "workspace" in p &&
    (p.workspace === "none" || p.workspace === "isolated_clone" || p.workspace === "read_only_clone") &&
    (!("folders" in p) || p.folders === "started" || p.folders === "made") &&
    "image" in p &&
    typeof p.image === "string" &&
    (!("proxyHash" in p) || (typeof p.proxyHash === "string" && /^[a-f0-9]{64}$/.test(p.proxyHash)))
  );
}
export async function recover(host: SessionHostOptions) {
  const data = await read(join(host.root, "active.json"));
  if (data === undefined) return;
  const plan: unknown = JSON.parse(data);
  requireHost(validPlan(plan) && plan.receipt.projectId === host.projectId, "cleanup_marker_invalid");
  const errors = await new Resources(host, plan).cleanup(true);
  requireHost(!errors.length, "cleanup_failed");
}
