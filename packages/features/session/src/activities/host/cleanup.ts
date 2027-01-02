import { chmod, lstat, readdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  type AssemblyReceipt,
  type Fence,
  validateAssemblyReceipt,
  validateJournalRef,
} from "@acharapakha/factory-contracts";
import {
  type SessionPreparationEventType,
  type SessionPreparationTag,
  sessionPreparationStep,
} from "@acharapakha/factory-domain/runs";
import type { NetworkHandle, SandboxCreateSpec } from "@acharapakha/factory-ports/container-runtime";
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import type { HostAgent } from "./agent-comparison.ts";
import type { SessionHostOptions } from "./bindings.ts";
import { ENGINE_UNAVAILABLE, fromEngine, hash, Refusal, read, replace, requireHost, take } from "./private.ts";
import { publish } from "./proxy.ts";
import { directoryIdentity, parkWork, setWorkAside, workLocation, workMember } from "./unfinished.ts";
import { EMPTY_FOLDERS } from "./workspace-tools/empty.ts";
import { emptyRunFolders, type WorkspaceToolsServer } from "./workspace-tools/index.ts";

/** A reproduction has no session. The runner keeps a file for each in a folder with this name and the host's ID. */
export const REPRODUCTIONS = "reproductions-";

const legacy = "active.json";
const marker = (name: string) => name === legacy || (name.startsWith("active-") && name.endsWith(".json"));

function parsed(data: string): unknown {
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
}

async function finished(root: string, journal: string) {
  const file = await read(join(root, `${journal}.json`)).catch(() => undefined);
  const record: unknown = file && (parsed(file) as { record?: unknown } | undefined)?.record;
  const result = validateJournalRef(record) && record.variant === "found" && record.result;
  return result && result.variant === "completed" && result.turnOutcome === "result";
}

/** Reproductions and legacy markers have no independent run index. They still block the whole host. */
export async function hostClean(root: string, runs?: readonly string[]) {
  const list = (folder: string) =>
    readdir(folder).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    });
  for (const name of await list(root)) {
    if (marker(name)) {
      if (!runs || name === legacy) return false;
      const data = await read(join(root, name));
      if (data === undefined) continue;
      const plan = parsed(data);
      if (!validPlan(plan) || name !== markerName(plan.receipt) || runs.includes(plan.receipt.runId)) return false;
    }
    if (name.startsWith(REPRODUCTIONS) && (await list(join(root, name))).length) return false;
  }
  return true;
}

export function leftBehind(reason: unknown) {
  return reason === "process_left_behind" || reason === "run_folder_left_behind" || reason === "run_left_behind";
}

/** A trailing slash would make lstat follow a link at the root of the workspace. */
function absoluteFolder(path: unknown): path is string {
  return typeof path === "string" && path !== "/" && resolve(path) === path;
}

/** Only after machine.end, when no command can swap a directory for a link between lstat and chmod. */
export async function restoreAccess(path: string | Buffer) {
  if (typeof path === "string") {
    requireHost(absoluteFolder(path), "invalid_run_folder");
    path = Buffer.from(path);
  }
  const info = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!info?.isDirectory()) return;
  if ((info.mode & 0o700) !== 0o700) await chmod(path, (info.mode & 0o7777) | 0o700);
  // A command can create names that don't round-trip through UTF-8.
  const prefix = Buffer.concat([path, Buffer.from("/")]);
  // Each entry is checked with lstat above, so a link is never followed.
  for (const name of await readdir(path, { encoding: "buffer" })) await restoreAccess(Buffer.concat([prefix, name]));
}

interface Plan {
  /** Only a successful close or an owner check can clear this. */
  leftBehind?: string;
  receipt: AssemblyReceipt;
  workspace: SandboxCreateSpec["workspace"];
  image: string;
  proxyHash?: string;
  /** Present from the first save. Keep the path even when a protected value rules out parking work. */
  machine?: { workspace: string | null };
  /** `started`: some may exist and nothing of the agent is in them. `made`: a sandbox may have used them. */
  folders?: "started" | "made";
  work?: {
    workspace: string;
    revision: string;
    finalJournal?: string;
    restoringDirectory?: string;
    /** All that its agents wrote was searched for protected values, so another run may go on from it. */
    searched?: true;
    /** The agent's output could not be read or searched in full. Nobody goes on from it. */
    unread?: true;
  };
}
export function attemptPath(root: string, { runId, attemptId, generation }: Fence) {
  return join(root, `${hash(JSON.stringify([runId, attemptId, generation]))}.attempt`);
}
function operation({ projectId, runId, assignmentId, attemptId, generation }: AssemblyReceipt) {
  return hash(JSON.stringify([projectId, runId, assignmentId, attemptId, generation])).slice(7);
}
const markerName = (receipt: AssemblyReceipt) => `active-${operation(receipt)}.json`;

export class Resources {
  readonly marker: string;
  readonly scratch: string;
  readonly host: SessionHostOptions;
  readonly plan: Plan;
  readonly scope: SandboxCreateSpec["scope"];
  readonly operationId: string;
  program?(): HostAgent["process"];
  network?: NetworkHandle;
  containerId?: string;
  tools?: WorkspaceToolsServer;
  /** A disk inventory cannot tell whether the program is still open in this worker. */
  local: { closeProgram?: () => Promise<void>; unsaved?: string } = {};
  state: SessionPreparationTag = "preparing";
  readonly errors: string[] = [];
  /** An outage of the container engine kept a step from its end. */
  engineAway = false;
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
  constructor(host: SessionHostOptions, plan: Plan, name = markerName(plan.receipt)) {
    this.host = host;
    this.tracing = host.tracing;
    this.plan = plan;
    const { projectId, runId, assignmentId } = plan.receipt;
    this.scope = { kind: "sandbox", projectId, runId, assignmentId };
    this.operationId = operation(plan.receipt);
    this.marker = join(host.root, name);
    this.scratch = join(host.root, `turns-${this.operationId}`);
  }
  move(event: SessionPreparationEventType) {
    const next = sessionPreparationStep(this.state, event, () => false);
    requireHost(next, "invalid_transition");
    this.state = next.to;
  }
  get base() {
    const { scope, operationId, plan } = this;
    const { provider } = plan.receipt;
    return {
      operationId,
      scope,
      workspace: plan.workspace,
      image: plan.image,
      provider,
      profileClass: "sandbox-base",
    } as const;
  }
  get workBox() {
    const operationId = `${this.operationId}-kept`;
    return { operationId, scope: { ...this.scope, assignmentId: operationId } };
  }
  async saveWork(work: Plan["work"]) {
    if (work) this.plan.work = work;
    else if (this.plan.work) delete this.plan.work;
    else return;
    await this.save().catch(() =>
      this.#report("unfinished_work_marker_failed", "The workspace's recovery record could not be saved"),
    );
  }
  /** Only an attempt without a token can be prepared again. */
  issued() {
    return replace(attemptPath(this.host.root, this.plan.receipt), "issued");
  }
  async save(plan = this.plan) {
    await replace(this.marker, JSON.stringify(plan));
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
    } catch (error) {
      if (error instanceof Refusal && error.message === ENGINE_UNAVAILABLE) this.engineAway = true;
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
  async #removeContainer(recovery?: "disk" | "memory") {
    const { scope, plan } = this;
    const { containers } = this.host;
    // A failed create may have reached the engine. A restarted worker has no handles.
    if (!this.network || !this.containerId)
      await this.step("inventory_failed", async () => {
        const items = fromEngine(await containers.listManaged({ projectId: scope.projectId }), "inventory_failed");
        const found = items.containers.find(
          (i) =>
            i.kind === "sandbox" &&
            (i.operationId === this.operationId ||
              (i.operationId === EMPTY_FOLDERS &&
                i.labels["factory.run_id"] === scope.runId &&
                i.labels["factory.assignment_id"] === scope.assignmentId)),
        );
        if (found) this.containerId = found.id;
        const reader = items.containers.find((i) => i.operationId === this.workBox.operationId);
        if (reader) await containers.remove(reader.id, this.workBox.scope, { force: true }).catch(() => {});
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
        this.network = fromEngine(made, "network_failed");
      });
    const { containerId } = this;
    if (containerId)
      await this.step("container_remove_failed", async () => {
        const result = await containers.remove(containerId, scope, { force: true });
        if (result.ok || result.error.kind === "not_found") return;
        fromEngine(result, "remove_failed");
      });
  }
  async cleanup(recovery?: "disk" | "memory") {
    const { host, scope, plan } = this;
    const { containers } = host;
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
    const key = plan.proxyHash;
    const revoke = () => key && this.step("proxy_revoke_failed", () => publish(host, key));
    if (plan.machine) {
      await this.step("machine_stop_failed", async () => {
        requireHost((await host.machine?.end(this.scratch)) === true, "machine_stop_failed");
      });
      if (this.errors.includes("machine_stop_failed")) {
        await revoke();
        return this.errors;
      }
    } else await this.#removeContainer(recovery);
    const { containerId, network } = this;
    // Before the swap the clone and the parked work have different identities.
    const work = plan.work;
    const restoring = work?.restoringDirectory;
    let directory: string | undefined;
    if (work && restoring)
      await this.step("workspace_check_failed", async () => {
        directory = await directoryIdentity(work.workspace);
      });
    /** The agent may have used the folders. They stay "made" until they are empty. */
    const uncertain = ["inventory_failed", "container_remove_failed", "workspace_check_failed"].some((code) =>
      this.errors.includes(code),
    );
    const restored = directory !== undefined && directory === restoring;
    const used =
      plan.folders === "made" && (plan.machine || containerId !== undefined || recovery || uncertain || restored);
    if ((plan.machine || network) && used && !uncertain)
      await this.step("empty_folders_failed", async () => {
        const state = work?.unread ? "unread" : work?.searched ? "searched" : undefined;
        const slot = work && workLocation(plan.receipt, work.workspace, state);
        let kept = false;
        if (
          work &&
          slot &&
          (!restoring || restored) &&
          !(work.finalJournal && (await finished(host.root, work.finalJournal)))
        ) {
          // Not on a retry: then the work is already there.
          const before = work.unread && (await directoryIdentity(work.workspace)) && (await workMember(slot));
          if (before) await setWorkAside(join(slot, before));
          kept = await parkWork(work.workspace, slot, `${plan.receipt.runId}.${work.revision.padStart(64, "0")}`);
          if (restored) requireHost(kept, "unfinished_work_keep_failed");
          if (kept && work.unread)
            this.#report(
              "unfinished_work_unread",
              `Run ${plan.receipt.runId}: the agent's output could not be read or searched in full, so no agent goes on from its files. They stay in ${slot} until the item ends.`,
            );
        }
        if (plan.machine) {
          if (!kept && plan.machine.workspace) await restoreAccess(plan.machine.workspace);
        } else if (network) {
          fromEngine(
            await emptyRunFolders(containers, {
              ...this.base,
              workspace: kept || (restoring && directory === undefined) ? "none" : plan.workspace,
              networkId: network.id,
            }),
            "empty_failed",
          );
        }
        // A next try has nothing left to empty, and may find the folders gone.
        await this.folders("started");
      });
    await revoke();
    if (network) {
      const proxy = host.proxy;
      if (key && proxy && "containerId" in proxy)
        await this.step("proxy_disconnect_failed", async () => {
          fromEngine(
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
          fromEngine(await containers.removeNetwork(network.id, network.scope, { force: true }), "network_failed");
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
    await this.step("run_folder_failed", async () => {
      if (plan.machine) await restoreAccess(this.scratch);
      await rm(this.scratch, { force: true, recursive: true });
    });
    if (!this.errors.length) await this.step("cleanup_marker_failed", () => rm(this.marker, { force: true }));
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
    (!("machine" in p) ||
      (!!p.machine &&
        typeof p.machine === "object" &&
        "workspace" in p.machine &&
        (p.machine.workspace === null || absoluteFolder(p.machine.workspace)))) &&
    (!("folders" in p) || p.folders === "started" || p.folders === "made") &&
    (!("work" in p) ||
      (!!p.work &&
        typeof p.work === "object" &&
        "workspace" in p.work &&
        typeof p.work.workspace === "string" &&
        "revision" in p.work &&
        typeof p.work.revision === "string" &&
        /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(p.work.revision) &&
        (!("restoringDirectory" in p.work) ||
          (typeof p.work.restoringDirectory === "string" && /^\d+:\d+$/.test(p.work.restoringDirectory))) &&
        (!("searched" in p.work) || p.work.searched === true) &&
        (!("unread" in p.work) || p.work.unread === true) &&
        (!("finalJournal" in p.work) ||
          (typeof p.work.finalJournal === "string" && /^journal-[a-f0-9]{64}$/.test(p.work.finalJournal))))) &&
    "image" in p &&
    typeof p.image === "string" &&
    (!("proxyHash" in p) || (typeof p.proxyHash === "string" && /^[a-f0-9]{64}$/.test(p.proxyHash)))
  );
}
/** The host as it is for work in this place. */
export function hostAt(host: SessionHostOptions, place: Pick<SessionHostOptions, "proxy" | "machine">) {
  const { proxy: _proxy, machine: _machine, ...rest } = host;
  return { ...rest, ...place } satisfies SessionHostOptions;
}

async function recoverOne(host: SessionHostOptions, name: string, pending?: Resources) {
  const data = await read(join(host.root, name));
  const plan: unknown = data === undefined ? pending?.plan : JSON.parse(data);
  requireHost(
    validPlan(plan) &&
      plan.receipt.projectId === host.projectId &&
      (name === legacy || name === markerName(plan.receipt)),
    "cleanup_marker_invalid",
  );
  // The owner can have moved the project since this run began.
  const place = host.places?.[plan.machine ? "machine" : "sandbox"];
  if (place && !plan.machine !== !host.machine) host = hostAt(host, place);
  const resources = new Resources(host, plan, name);
  if (pending) {
    resources.local = pending.local;
    // The owner can clear a saved warning. A write that never succeeded needs another try.
    if (data === undefined) delete plan.leftBehind;
    if (pending.local.unsaved) plan.leftBehind = pending.local.unsaved;
  }
  await resources.cleanup(data === undefined ? "memory" : "disk");
  return resources;
}

export async function retryCleanup(pending: Resources) {
  const resources = await recoverOne(pending.host, markerName(pending.plan.receipt), pending);
  requireHost(!resources.errors.length, resources.engineAway ? ENGINE_UNAVAILABLE : "cleanup_failed");
}

export async function recover(host: SessionHostOptions) {
  const names = await readdir(host.root);
  // A machine run still needs its scratch folder to identify processes on the next try.
  const pending = new Set<string>();
  let failed = false;
  for (const name of names.filter(marker)) {
    try {
      const resources = await recoverOne(host, name);
      if (resources.errors.length) {
        failed = true;
        if (resources.plan.machine) pending.add(resources.scratch);
      }
    } catch {
      // One broken record must not prevent the cleanup of another run.
      failed = true;
      // It may be of a machine run, also on a host that no longer has `machine`.
      const id = /^active-([a-f0-9]{64})\.json$/.exec(name)?.[1];
      if (id) pending.add(join(host.root, `turns-${id}`));
    }
  }
  // Only startup can remove orphaned program folders. No session has been accepted yet.
  for (const name of names) {
    if (name !== "turns" && !/^turns-[a-f0-9]{64}$/.test(name)) continue;
    if (pending.has(join(host.root, name))) continue;
    try {
      await rm(join(host.root, name), { force: true, recursive: true });
    } catch {
      failed = true;
    }
  }
  requireHost(!failed, "cleanup_failed");
}
