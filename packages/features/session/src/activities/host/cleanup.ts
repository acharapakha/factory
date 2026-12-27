import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { type AssemblyReceipt, type Fence, validateAssemblyReceipt } from "@acharapakha/factory-contracts";
import {
  type SessionPreparationEventType,
  type SessionPreparationTag,
  sessionPreparationStep,
} from "@acharapakha/factory-domain/runs";
import type { NetworkHandle, ProviderKind, SandboxCreateSpec } from "@acharapakha/factory-ports/container-runtime";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import type { SessionHostOptions } from "./bindings.ts";
import { hash, read, replace, requireHost, take } from "./private.ts";
import { publish } from "./proxy.ts";
import { EMPTY_FOLDERS } from "./workspace-tools/empty.ts";
import { emptyRunFolders, type WorkspaceToolsServer } from "./workspace-tools/index.ts";

const PROVIDERS: readonly string[] = ["claude", "codex", "agy"] satisfies ProviderKind[];
export const isHostProvider = (provider: string): provider is ProviderKind => PROVIDERS.includes(provider);

/** A reproduction has no session. The runner keeps a file for each in a folder with this name and the host's ID. */
export const REPRODUCTIONS = "reproductions-";

/** Whether no session or reproduction in this folder still awaits its cleanup. */
export async function hostClean(root: string) {
  const list = (folder: string) =>
    readdir(folder).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
  for (const name of await list(root)) {
    if (name === "active.json") return false;
    if (name.startsWith(REPRODUCTIONS) && (await list(join(root, name))).length) return false;
  }
  return true;
}

export function leftBehind(reason: unknown) {
  return reason === "process_left_behind" || reason === "run_folder_left_behind" || reason === "run_left_behind";
}

interface Plan {
  /** Only a successful close or an owner check can clear this. */
  leftBehind?: string;
  /** Whose containers these are. A marker of an earlier version doesn't say. */
  hostId?: string;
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
/** What removing the rest of a run needs. No profile, account or program is among it. */
export type RecoveryHost = Pick<
  SessionHostOptions,
  "root" | "projectId" | "containers" | "workspace" | "proxy" | "report" | "tracing"
>;
export class Resources {
  readonly host: RecoveryHost;
  readonly plan: Plan;
  readonly scope: SandboxCreateSpec["scope"];
  readonly operationId: string;
  network?: NetworkHandle;
  containerId?: string;
  tools?: WorkspaceToolsServer;
  /** A disk inventory cannot tell whether the program is still open in this worker. */
  local: { closeProgram?: () => Promise<void>; unsaved?: string } = {};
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
  constructor(host: RecoveryHost, plan: Plan) {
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
    requireHost(isHostProvider(provider), "provider_unsupported");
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
  async save(plan = this.plan) {
    await replace(join(this.host.root, "active.json"), JSON.stringify(plan));
    delete this.local.unsaved;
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
  async programFailed(error: unknown) {
    if (!(error instanceof RuntimeFault && leftBehind(error.reason))) return;
    if (this.plan.leftBehind === error.reason && !this.local.unsaved) return error;
    this.plan.leftBehind = error.reason;
    this.local.unsaved = error.reason;
    await this.step("cleanup_marker_failed", () => this.save());
    return error;
  }
  async closeProgram() {
    const close = this.local.closeProgram;
    if (close)
      await this.step("handle_close_failed", async () => {
        try {
          await close();
        } catch (error) {
          if ((await this.programFailed(error))?.requiresHostCheck) delete this.local.closeProgram;
          throw error;
        }
        // Keep the idempotent close until a restart can see its success too.
        if (this.plan.leftBehind) {
          delete this.plan.leftBehind;
          delete this.local.unsaved;
          await this.save();
        }
        delete this.local.closeProgram;
      });
    const reason = this.plan.leftBehind;
    if (reason && !close) {
      if (this.local.unsaved) await this.step("cleanup_marker_failed", () => this.save());
      this.errors.push(reason);
      this.#report(reason, "Check the host before clearing its cleanup marker.");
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
  async cleanup(recovery?: "disk" | "memory") {
    const { host, scope, plan } = this;
    const { containers, root } = host;
    try {
      this.redactions.dispose();
    } catch {
      // Redaction cleanup cannot prevent sandbox cleanup.
    }
    this.move("cleanup");
    if (recovery === "memory" && this.local.closeProgram)
      this.#report("cleanup_marker_missing", "The cleanup marker is gone. Retrying cleanup on this worker.");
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
    if (recovery && !this.network && plan.folders === "made" && !this.errors.includes("inventory_failed"))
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
    const used = plan.folders === "made" && (containerId !== undefined || recovery || uncertain);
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
    (!("hostId" in p) || typeof p.hostId === "string") &&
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
export async function recover(host: RecoveryHost, pending?: Resources) {
  const data = await read(join(host.root, "active.json"));
  const plan: unknown = data === undefined ? pending?.plan : JSON.parse(data);
  if (!pending && data === undefined) return;
  requireHost(validPlan(plan) && plan.receipt.projectId === host.projectId, "cleanup_marker_invalid");
  const resources = new Resources(host, plan);
  if (pending) {
    resources.local = pending.local;
    // The owner can clear a saved warning. A write that never succeeded needs another try.
    if (data === undefined) delete plan.leftBehind;
    if (pending.local.unsaved) plan.leftBehind = pending.local.unsaved;
  }
  await resources.cleanup(data === undefined ? "memory" : "disk");
  requireHost(!resources.errors.length, "cleanup_failed");
}

/**
 * The other host that left a run in this folder. It gave its containers another label, so recovery under this name
 * wouldn't find them and would still remove the marker that tells of them.
 */
export async function leftByOther(root: string, hostId: string): Promise<string | undefined> {
  const data = await read(join(root, "active.json"));
  const plan: unknown = data === undefined ? undefined : JSON.parse(data);
  if (validPlan(plan) && plan.hostId !== undefined && plan.hostId !== hostId) return plan.hostId;
  for (const name of await readdir(root)) {
    const other = name.startsWith(REPRODUCTIONS) ? name.slice(REPRODUCTIONS.length) : hostId;
    if (other !== hostId && (await readdir(join(root, name))).length) return other;
  }
}

/**
 * Removes what the last run of this host left: container, network and folders. Journals, mirrors, outputs and usage
 * stay, because a later start goes on from them. Only for a caller that knows that no other host uses this folder.
 */
export async function recoverHost(host: RecoveryHost) {
  await rm(join(host.root, "turns"), { force: true, recursive: true });
  await recover(host);
}
