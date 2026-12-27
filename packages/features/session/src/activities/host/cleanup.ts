import { rm } from "node:fs/promises";
import { join } from "node:path";
import { type AssemblyReceipt, type Fence, validateAssemblyReceipt } from "@acharapakha/factory-contracts";
import {
  type SessionPreparationEventType,
  type SessionPreparationTag,
  sessionPreparationStep,
} from "@acharapakha/factory-domain/runs";
import type { ViewHandle } from "@acharapakha/factory-ports/attach-view";
import type { NetworkHandle, SandboxCreateSpec } from "@acharapakha/factory-ports/container-runtime";
import type { SessionHostOptions } from "./bindings.ts";
import { hash, read, replace, requireHost, take } from "./private.ts";
import { publish } from "./proxy.ts";
import { EMPTY_FOLDERS } from "./workspace-tools/empty.ts";
import { emptyRunFolders, type WorkspaceToolsServer } from "./workspace-tools/index.ts";

function leftBehind(reason: unknown) {
  return reason === "process_left_behind" || reason === "run_folder_left_behind" || reason === "run_left_behind";
}

interface Plan {
  /** A failed start gave us no handle to retry. An inventory cannot prove this resource gone. */
  leftBehind?: string;
  receipt: AssemblyReceipt;
  workspace: SandboxCreateSpec["workspace"];
  image: string;
  proxyHash?: string;
  /** `started`: some may exist and nothing of the agent is in them. `made`: a container may have used them. */
  folders?: "started" | "made";
}
export function attemptPath(root: string, { runId, attemptId, generation }: Fence) {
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
  /** A disk inventory cannot tell whether these handles are still open in this worker. */
  local: { view?: ViewHandle; closeProgram?: () => Promise<void> } = {};
  state: SessionPreparationTag = "preparing";
  readonly errors: string[] = [];
  constructor(host: SessionHostOptions, plan: Plan) {
    this.host = host;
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
  save(plan = this.plan) {
    return replace(join(this.host.root, "active.json"), JSON.stringify(plan));
  }
  async folders(state: NonNullable<Plan["folders"]>) {
    await this.save({ ...this.plan, folders: state });
    this.plan.folders = state;
  }
  #report(code: string, next?: string) {
    try {
      this.host.report(code, next);
    } catch {
      // A diagnostic must never interrupt cleanup.
    }
  }
  async step(code: string, action: () => Promise<void>) {
    // A timeout cannot stop an engine call. Keep the queue closed until it settles.
    const warning = setTimeout(() => {
      const step = code.replace(/_failed$/, "").replaceAll("_", " ");
      this.#report(
        "cleanup_pending",
        `Still waiting for ${step} for run ${this.scope.runId}. The host remains occupied.`,
      );
    }, 120_000).unref();
    try {
      await action();
    } catch {
      this.errors.push(code);
      this.#report(code);
    } finally {
      clearTimeout(warning);
    }
  }
  async startFailed(reason: string) {
    if (!leftBehind(reason)) return;
    this.plan.leftBehind = reason;
    await this.step("cleanup_marker_failed", () => this.save());
  }
  async closeProgram() {
    const reason = this.plan.leftBehind;
    if (reason) {
      this.errors.push(reason);
      this.#report(
        reason,
        "The program failed to clean up before start. Check the host before clearing its cleanup marker.",
      );
    }
    const close = this.local.closeProgram;
    if (close)
      await this.step("handle_close_failed", async () => {
        await close();
        delete this.local.closeProgram;
      });
  }
  async retryWithoutMarker() {
    if (this.local.closeProgram || this.local.view)
      this.#report("cleanup_marker_missing", "The cleanup marker is gone. Retrying open handles on this worker.");
    await this.closeProgram();
    await this.closeView();
  }
  async closeView() {
    const { view } = this.local;
    if (view)
      await this.step("view_stop_failed", async () => {
        await this.host.view.stop(view);
        delete this.local.view;
      });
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
    this.move("cleanup");
    await this.closeProgram();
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
    const uncertain = this.errors.includes("inventory_failed") || this.errors.includes("container_remove_failed");
    const used = plan.folders === "made" && (containerId !== undefined || restarting || uncertain);
    if (network && used && !uncertain)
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
      if (!uncertain && !this.errors.includes("empty_folders_failed"))
        await this.step("network_remove_failed", async () => {
          take(await containers.removeNetwork(network.id, network.scope, { force: true }), "network_failed");
        });
    }
    // The host could delete some of the folders and fail on a private one. The next try then couldn't mount them.
    if (plan.folders && !(used && plan.folders === "made"))
      await this.step("workspace_remove_failed", async () => {
        // Even an unused workspace can be partly removed when the worker dies.
        if (plan.folders === "made") await this.folders("started");
        take(await host.workspace.remove(scope), "workspace_failed");
        // Folders that are gone can't be mounted, so a next try must not empty them.
        delete plan.folders;
        await this.save();
      });
    await this.closeView();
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
    (!("leftBehind" in p) || leftBehind(p.leftBehind)) &&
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
export async function recover(host: SessionHostOptions, pending?: Resources) {
  const data = await read(join(host.root, "active.json"));
  const plan: unknown = data === undefined ? pending?.plan : JSON.parse(data);
  if (!pending && data === undefined) return;
  requireHost(validPlan(plan) && plan.receipt.projectId === host.projectId, "cleanup_marker_invalid");
  const resources = new Resources(host, plan);
  if (pending) {
    resources.local = pending.local;
    if (pending.plan.leftBehind) resources.plan.leftBehind = pending.plan.leftBehind;
  }
  if (data === undefined) await resources.retryWithoutMarker();
  else await resources.cleanup(true);
  requireHost(!resources.errors.length, "cleanup_failed");
}
