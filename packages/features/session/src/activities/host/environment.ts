import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { connect, createServer, type Socket } from "node:net";
import { join } from "node:path";
import {
  type EnvironmentBuildStatus,
  validateEnvironmentBuildStatus,
  validateItemId,
} from "@acharapakha/factory-contracts";
import lifecycle from "../../../environment.machine.json" with { type: "json" };
import type { SandboxHosts, SessionHostOptions } from "./bindings.ts";
import { hash, privateParent, Refusal, read, replace, requireHost, take } from "./private.ts";
import { attach, publish } from "./proxy.ts";

type Phase = "requested" | "building" | "ready" | "refused";
function transition(phase: Phase, event: "reuse" | "build" | "pin" | "fail"): Phase {
  const next = lifecycle.transitions.find((row) => row.from === phase && row.event === event)?.to;
  if (next === "ready" || next === "building" || next === "refused") return next;
  throw new Error(`${phase} does not accept ${event}`);
}

type BuildTarget = { repository: string; baseRevision: string };
type Target = BuildTarget & { itemId?: string };
type Pin = BuildTarget & { itemId: string; image: string; brief: string };
type BuildRefusal = { failure: string; proposed?: true };
type Build = (input: {
  repository: string;
  hosts: SandboxHosts;
  network: {
    name: string;
    env: Record<"HTTP_PROXY" | "HTTPS_PROXY" | "http_proxy" | "https_proxy" | "NO_PROXY", string>;
  };
  signal: AbortSignal;
}) => Promise<string | BuildRefusal | undefined>;

type SavedEnvironment = {
  revision: string;
  current(): Promise<boolean>;
  target(signal: AbortSignal): Promise<BuildTarget>;
};

export const environmentBuildFile = "environment-build.json";
const outputLimit = 16000;

export function parseEnvironmentBuild(raw: string, revision: string) {
  const record: unknown = JSON.parse(raw);
  if (
    !record ||
    typeof record !== "object" ||
    !("revision" in record) ||
    record.revision !== revision ||
    !("status" in record) ||
    !validateEnvironmentBuildStatus(record.status)
  )
    return;
  const { state, since, untrustedOutput } = record.status;
  const baseRevision = "baseRevision" in record ? record.baseRevision : undefined;
  if (baseRevision !== undefined && !commitId(baseRevision)) return;
  const status: EnvironmentBuildStatus = {
    state,
    since,
    ...(state === "failed" && untrustedOutput !== undefined && { untrustedOutput }),
  };
  return { baseRevision, status };
}

function commitId(value: unknown): value is string {
  return typeof value === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
}

function target(value: unknown): value is Target {
  return (
    !!value &&
    typeof value === "object" &&
    (!("itemId" in value) || validateItemId(value.itemId)) &&
    "repository" in value &&
    typeof value.repository === "string" &&
    /^[A-Za-z0-9][\w.-]{0,127}$/.test(value.repository) &&
    "baseRevision" in value &&
    commitId(value.baseRevision)
  );
}
const imageRef = /^[\w][\w./:-]*@sha256:[a-f0-9]{64}$/;
const path = (root: string, itemId: string) => join(root, `environment-${hash(itemId).slice(7)}.json`);
const failurePath = (root: string, itemId: string) => `${path(root, itemId)}.failure`;

/** Untrusted text for the item's authorized refusal read only. */
export function environmentFailure(root: string, itemId: string) {
  return read(failurePath(root, itemId));
}

export async function ticketEnvironment(root: string, itemId: string) {
  const raw = await read(path(root, itemId));
  if (raw === undefined) return;
  const pin: unknown = JSON.parse(raw);
  requireHost(
    target(pin) &&
      pin.itemId === itemId &&
      "image" in pin &&
      typeof pin.image === "string" &&
      imageRef.test(pin.image) &&
      "brief" in pin &&
      typeof pin.brief === "string",
    "invalid_environment_pin",
  );
  return { ...pin, image: pin.image, brief: pin.brief };
}

async function buildImage(
  host: SessionHostOptions,
  { repository, baseRevision }: BuildTarget,
  build: Build,
  signal: AbortSignal,
) {
  const { containers, workspace, projectId } = host;
  requireHost(host.proxy && "containerId" in host.proxy, "proxy_missing");
  const source = await host.repository(repository);
  const runId = randomUUID();
  const scope = { projectId, runId, assignmentId: runId };
  const clone = take(
    await workspace.prepare({ scope, repository: { path: source.path, baseRevision }, signal }),
    "export_failed",
  );
  await using cleanup = new AsyncDisposableStack();
  cleanup.defer(async () => {
    take(await workspace.remove(scope), "export_cleanup_failed");
  });
  requireHost(clone.workspace, "export_failed");
  // Only the checkout goes to Docker. Git metadata would also defeat the content cache.
  await rm(join(clone.workspace, ".git"), { recursive: true, force: true });
  const net = take(
    await containers.createNetwork({ operationId: runId, scope: { kind: "sandbox-network", projectId, runId } }),
    "network_failed",
  );
  cleanup.defer(async () => {
    take(await containers.removeNetwork(net.id, net.scope, { force: true }), "network_cleanup_failed");
  });
  const token = randomBytes(32).toString("hex");
  cleanup.defer(() => publish(host, hash(token).slice(7)));
  const proxy = await attach(host, net, source.hosts, token, source.npmRegistry);
  const url = proxy.HTTPS_PROXY.replace("@", ":@");
  const env = { HTTPS_PROXY: url, HTTP_PROXY: url, https_proxy: url, http_proxy: url, NO_PROXY: proxy.NO_PROXY };
  // Await before disposing the network, proxy grant and checkout.
  return await build({ repository: clone.workspace, hosts: source.hosts, network: { name: net.name, env }, signal });
}

const address = (root: string) => join(root, "environment.socket");
// One bounded line per private connection. Admission continues only on an answer that says ready.
async function line(socket: Socket) {
  let text = "";
  for await (const chunk of socket.iterator({ destroyOnReturn: false })) {
    text += String(chunk);
    requireHost(text.length <= 2048, "invalid_environment_request");
    if (text.endsWith("\n")) return text.trimEnd();
  }
  throw new Error("Missing environment reply");
}

/** Only an explicit refusal returns false. A missing or broken connection gives no answer. */
export async function requestEnvironment(root: string, request: Target, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const socketPath = await read(address(root));
  if (!socketPath) return;
  const socket = connect({ path: socketPath, signal });
  socket.setTimeout(26 * 60_000, () => socket.destroy());
  try {
    socket.write(`${JSON.stringify(request)}\n`);
    const reply = await line(socket);
    if (reply === "ready" || reply === "refused") return reply === "ready";
  } finally {
    socket.destroy();
  }
}

/**
 * Only the local control worker can ask for a build. It never supplies a path, proxy grant or image.
 * With `"no-image"`, for work that runs in no image, a new item is answered without a pin.
 */
export async function serveEnvironments(
  host: SessionHostOptions,
  brief: string | false,
  build?: Build | "no-image",
  saved?: SavedEnvironment,
) {
  const { root } = host;
  await privateParent(root);
  // A full project path can exceed the platform's Unix socket path limit.
  const folder = await mkdtemp("/tmp/factory-environment-");
  const socketPath = join(folder, "build");
  await using lifetime = new AsyncDisposableStack();
  lifetime.defer(() => rm(folder, { recursive: true, force: true }));
  const stop = new AbortController();
  const pending = new Set<Promise<void>>();
  const busy = new Set<string>();
  const dockerBuild = typeof build === "function" ? build : undefined;
  const publishBuild = (state: EnvironmentBuildStatus["state"], baseRevision?: string, untrustedOutput?: string) =>
    replace(
      join(root, environmentBuildFile),
      JSON.stringify({
        revision: saved?.revision,
        baseRevision,
        status: { state, since: new Date().toISOString(), ...(untrustedOutput && { untrustedOutput }) },
      }),
    );
  async function checkSaved(input?: BuildTarget): Promise<string | BuildRefusal> {
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(25 * 60_000)]);
    const { baseRevision } = input ?? {};
    const failed =
      "Could not build the saved environment. Check the target mirror, proxy and Docker, then restart the project.";
    await publishBuild("building", baseRevision);
    let result: string | BuildRefusal | undefined;
    try {
      if (brief === false)
        result = { failure: "Remove the secret from the project environment and restart the project." };
      else if (dockerBuild && input) result = await buildImage(host, input, dockerBuild, signal);
      else result = host.image;
      signal.throwIfAborted();
      if (typeof result === "string" && !imageRef.test(result)) result = undefined;
    } catch {
      result = undefined;
    }
    if (stop.signal.aborted) {
      await publishBuild("not_built", baseRevision);
      return { failure: failed };
    }
    if (typeof result === "string" || result?.proposed) {
      await publishBuild("built", baseRevision);
      return result;
    }
    const failure = result?.failure || failed;
    await publishBuild("failed", baseRevision, failure.length <= outputLimit ? failure : failed);
    return { failure };
  }
  let last: { baseRevision: string; result: ReturnType<typeof checkSaved> } | undefined;
  let building: ReturnType<typeof checkSaved> | undefined;
  async function imageForSaved(input: Target, signal: AbortSignal): Promise<string | BuildRefusal> {
    requireHost(saved && (await saved.current()), "environment_target_changed");
    if (!dockerBuild) {
      requireHost(initial, "environment_unavailable");
      return initial;
    }
    const changed = { failure: "The target branch moved during the environment check. Start the ticket again." };
    for (;;) {
      signal.throwIfAborted();
      const target = await saved.target(signal);
      if (target.repository !== input.repository || target.baseRevision !== input.baseRevision) return changed;
      const previous = last;
      if (previous?.baseRevision === input.baseRevision) {
        const image = await previous.result;
        // A ticket can rebuild an image removed from the local cache.
        if (!input.itemId || typeof image !== "string" || (await host.containers.inspectImage(image)).ok) return image;
        if (last !== previous) continue;
        last = undefined;
      }
      if (building) {
        if (input.itemId)
          return {
            failure:
              "Another target commit is still building. Check the project build status, then start the ticket again.",
          };
        await building;
        continue;
      }
      signal.throwIfAborted();
      const result = recordedBuild(input).finally(() => {
        building = undefined;
      });
      building = result;
      last = { baseRevision: input.baseRevision, result };
      return result;
    }
  }

  function recordedBuild(input?: BuildTarget) {
    return checkSaved(input).catch(() => {
      const failure = "Could not record the environment build. Check the runner’s data folder and restart the project.";
      host.progress(failure);
      return { failure };
    });
  }
  let initial: ReturnType<typeof checkSaved> | undefined;
  async function handle(socket: Socket) {
    const cancelled = new AbortController();
    socket.on("error", () => cancelled.abort());
    socket.on("close", () => cancelled.abort());
    socket.setTimeout(26 * 60_000, () => socket.destroy());
    const signal = AbortSignal.any([cancelled.signal, stop.signal]);
    const input: unknown = JSON.parse(await line(socket));
    requireHost(target(input), "invalid_environment_request");
    const { itemId, repository, baseRevision } = input;
    if (itemId === undefined) {
      const result = await imageForSaved(input, signal);
      socket.end(typeof result === "string" || result.proposed ? "ready\n" : "refused\n");
      return;
    }
    requireHost(!busy.has(itemId), "environment_busy");
    busy.add(itemId);
    let phase: Phase = "requested";
    try {
      await rm(failurePath(root, itemId), { force: true });
      const pin = await ticketEnvironment(root, itemId);
      if (pin) {
        requireHost(pin.repository === repository && pin.baseRevision === baseRevision, "environment_target_changed");
        phase = transition(phase, "reuse");
      } else {
        if (build === "no-image" && !saved) {
          socket.end("ready\n");
          return;
        }
        phase = transition(phase, "build");
        const image = saved
          ? await imageForSaved(input, signal)
          : dockerBuild
            ? await buildImage(host, input, dockerBuild, signal)
            : host.image;
        if (typeof image === "object") {
          await replace(failurePath(root, itemId), image.failure);
          throw new Refusal("environment_build_failed");
        }
        requireHost(brief !== false && image && imageRef.test(image), "environment_build_failed");
        if (saved) requireHost(await saved.current(), "environment_target_changed");
        signal.throwIfAborted();
        if (build === "no-image") {
          socket.end("ready\n");
          return;
        }
        await replace(
          path(root, itemId),
          JSON.stringify({ itemId, repository, baseRevision, image, brief } satisfies Pin),
        );
        host.progress(`Item ${itemId} uses ${image} from ${repository} at ${baseRevision}.`);
        phase = transition(phase, "pin");
      }
    } catch (error) {
      phase = transition(phase, "fail");
      const reason = error instanceof Refusal ? error.message : "environment_unavailable";
      host.report(reason, `Could not prepare item ${itemId} at ${baseRevision}.`);
    } finally {
      busy.delete(itemId);
    }
    requireHost(phase === "ready", "environment_refused");
    socket.end("ready\n");
  }
  const server = createServer((socket) => {
    const job = handle(socket)
      .catch(() => {
        host.report(
          "environment_refused",
          "Check the project environment, target revision, proxy and Docker, then start the ticket again.",
        );
        socket.end("refused\n");
      })
      .finally(() => pending.delete(job));
    pending.add(job);
  });
  server.listen(socketPath);
  await once(server, "listening");
  lifetime.defer(async () => {
    server.close();
    stop.abort();
    await initial;
    await Promise.allSettled(pending);
    await rm(address(root), { force: true });
  });
  if (saved) {
    if (dockerBuild) {
      await publishBuild("not_built").catch(() =>
        host.progress("Could not clear the environment build status. Check the runner’s data folder."),
      );
    } else initial = recordedBuild();
  }
  await replace(address(root), socketPath);
  return lifetime.move();
}
