import { join, relative } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type {
  CancelResult,
  ContainerExit,
  ContainerRuntime,
  ContainerScope,
  ContainerState,
  LogChunk,
  LogOptions,
  SandboxCreateSpec,
} from "@acharapakha/factory-ports/container-runtime";
import { mounts } from "./checks.ts";
import { defaultStopMs, startExec } from "./exec.ts";
import { securityOptions } from "./health.ts";
import {
  identify,
  isEngineId,
  isSafeId,
  type Labels,
  labelScope,
  networkScope,
  objectName,
  ownedContainer,
  scopeLabels,
  violation,
} from "./ownership.ts";
import { invalid } from "./profile.ts";
import { type CreateBody, difference, type Observed, observe, type Translator } from "./readback.ts";
import { verifySkills } from "./skills.ts";
import { execOutcome, execStreams, frames } from "./stream.ts";
import type { DockerProfileOptions } from "./translate.ts";
import { type Client, connect, fail, io, type Outcome, ok, readJson, record } from "./transport.ts";

export interface ContainerOptions extends DockerProfileOptions {
  readonly sleep?: (ms: number) => Promise<void>;
  /** How long a new sandbox may take to become ready. Defaults to 30 seconds. */
  readonly keeperReadyTimeoutMs?: number;
}

type Context = Extract<ContainerState, { status: "running" }>["context"];

/** What this connector asked for. Without it a container's configuration cannot be proved. */
interface Created {
  readonly body: CreateBody;
  readonly context: Context;
  readonly scanner: SandboxCreateSpec["outputScanner"];
  readonly skills: SandboxCreateSpec["skills"];
  /** The persistent keeper signals readiness. A one-shot command and a resource do not. */
  readonly keeper: boolean;
  verified: boolean;
}

type Operations = Pick<
  ContainerRuntime,
  | "createSandbox"
  | "createResource"
  | "reconcileContainer"
  | "start"
  | "exec"
  | "wait"
  | "stop"
  | "remove"
  | "inspect"
  | "logs"
>;

// A start can succeed and the process still exit at once, so watch one that has no readiness signal.
const settleMs = 1000;
const maxStopSeconds = 86_400;
const statusFailed = 70;
const mountFailed = 71;
// Runs before any agent exec: PID 1 is ready, its restrictions hold and its writable mounts are.
const readiness = `[ -e /tmp/.keeper-ready ] || exit 1
n=0
while read -r key value _; do
  case "$key$value" in Seccomp:2 | NoNewPrivs:1 | CapEff:0000000000000000) n=$((n + 1)) ;; esac
done < /proc/1/status
[ "$n" = 3 ] || exit ${statusFailed}
for dir; do [ -w "$dir" ] || exit ${mountFailed}; done`;

const readbackMismatch = (id: string, field: string) => fail({ kind: "readback_mismatch", id, field });
const startFailed = (id: string, exit: ContainerExit) => fail({ kind: "start_failed", id, exit });
const wrongState = (id: string, expected: string, actual: string) =>
  fail({ kind: "invalid_state", id, expected, actual });
const isUncertain = (result: Outcome<unknown>) =>
  !result.ok && ["timeout", "io", "unavailable"].includes(result.error.kind);

export function containers(options: ContainerOptions, translator: Translator) {
  const { instanceId, dataRoot, sleep: pause = sleep, keeperReadyTimeoutMs = 30_000 } = options;
  const created = new Map<string, Created>();
  // Requests whose create did not answer with a container, until reconciliation finds what they made.
  const unsettled = new Map<string, Created>();
  const requestKey = (name: string, operationId: unknown) => `${name} ${operationId}`;

  /** What proves that a container was made for this request. A retry carries a new timestamp. */
  function requestLabels({ body }: Created): Labels {
    const { "factory.created_at_ms": _created, ...labels }: Labels = body.Labels;
    return labels;
  }

  async function look(client: Client, id: string, expected: Labels): Promise<Outcome<Observed>> {
    const found = await ownedContainer(client, instanceId, id, expected);
    return found.ok ? observe(found.value) : found;
  }

  /** Every operation on an existing container starts here. */
  async function owned(id: string, scope: ContainerScope, expected: Labels = {}) {
    const labels = scopeLabels(instanceId, scope);
    if (!labels.ok) return labels;
    const connection = await connect(options);
    if (!connection.ok) return connection;
    const client = connection.value;
    const seen = await look(client, id, { ...expected, ...labels.value });
    return seen.ok ? ok({ client, seen: seen.value }) : seen;
  }

  /** Stop, then kill. Only a read-back that shows no running process confirms either. */
  async function terminate(
    client: Client,
    { id, labels }: Pick<Observed, "id" | "labels">,
    timeoutMs: number,
  ): Promise<Outcome<CancelResult>> {
    const seconds = Math.min(Math.ceil(timeoutMs / 1000), maxStopSeconds);
    const path = `/containers/${id}`;
    const attempts = [
      [
        "container_stop",
        () => client.call("stop", id, "POST", `${path}/stop?t=${seconds}`, undefined, undefined, seconds * 1000),
      ],
      ["container_kill", () => client.call("kill", id, "POST", `${path}/kill`)],
    ] as const;
    for (const [method, attempt] of attempts) {
      await attempt();
      const seen = await look(client, id, labels);
      if (seen.ok && !seen.value.running) return ok({ terminated: true, method });
    }
    return fail({ kind: "termination_unconfirmed", id, reason: "the container may still be running" });
  }

  /** Compare a container, its host directories and, once running, its AppArmor profile with the request. */
  async function check(
    client: Client,
    seen: Observed,
    { body, context, skills }: Created,
    running: boolean,
  ): Promise<Outcome<Observed>> {
    const { id, imageId, raw } = seen;
    if (running && !seen.running) return startFailed(id, seen.exit);
    const image = await client.call("inspectImage", imageId, "GET", `/images/${encodeURIComponent(imageId)}/json`);
    if (!image.ok) return image;
    if (!record(image.value) || !record(image.value.Config)) return io("invalid image inspection");
    const network = scopeLabels(instanceId, networkScope(context.scope));
    if (!network.ok) return network;
    const field = difference(raw, body, objectName(network.value), image.value.Config.Env, running);
    if (field) return readbackMismatch(id, field);
    const { scope } = context;
    const project = join(dataRoot, "projects", scope.projectId);
    const paths = body.HostConfig.Mounts.map((m) => ({
      path: relative(project, m.Source),
      target: m.Target,
      readOnly: m.ReadOnly,
    }));
    const binds = await mounts(dataRoot, scope, paths, options.fs?.readAcl);
    if (!binds.ok) return binds;
    const staged = await verifySkills(binds.value, skills);
    if (!staged.ok) return staged;
    if (!running) return ok(seen);
    const info = await client.call("info", "", "GET", "/info");
    if (!info.ok) return info;
    const has = record(info.value) ? securityOptions(info.value) : undefined;
    if (!has) return io("invalid Docker security options");
    // The engine's own profile. No container of this connector names another one.
    return has("apparmor") && raw.AppArmorProfile !== "docker-default"
      ? readbackMismatch(id, "AppArmorProfile")
      : ok(seen);
  }
  async function verify(client: Client, id: string, request: Created, running: boolean) {
    const seen = await look(client, id, requestLabels(request));
    return seen.ok ? check(client, seen.value, request, running) : seen;
  }

  /** Accept a container only if it matches its request. Remove one that does not, unless it has already run. */
  async function adopt(client: Client, id: string, request: Created) {
    const labels = requestLabels(request);
    const found = await look(client, id, labels);
    // Without that proof the object may be someone else's, so it stays for reconciliation.
    if (!found.ok) return found;
    const { name, state, imageId } = found.value;
    const key = requestKey(name, labels["factory.operation_id"]);
    const checked = await check(client, found.value, request, false);
    if (checked.ok) {
      unsettled.delete(key);
      created.set(id, request);
      return ok({ id, name, scope: request.context.scope, imageId });
    }
    if (isUncertain(checked) || state !== "created") return checked;
    // Without force the daemon refuses if someone has started it since the inspection.
    const removed = await client.call("remove", id, "DELETE", `/containers/${id}?v=1`);
    if (!removed.ok && removed.error.kind !== "not_found") return removed;
    unsettled.delete(key);
    return checked;
  }

  async function create(body: CreateBody, details: Pick<Created, "context" | "scanner" | "skills" | "keeper">) {
    const request: Created = { ...details, body, verified: false };
    const labels = scopeLabels(instanceId, details.context.scope);
    if (!labels.ok) return labels;
    const name = objectName(labels.value);
    const connection = await connect(options);
    if (!connection.ok) return connection;
    const client = connection.value;
    const reply = await client.call("createContainer", body.Image, "POST", `/containers/create?name=${name}`, body);
    const conflict = !reply.ok && reply.error.kind === "conflict";
    if (reply.ok || conflict || isUncertain(reply))
      unsettled.set(requestKey(name, body.Labels["factory.operation_id"]), request);
    if (conflict) return fail({ kind: "conflict", resource: "container", name });
    if (!reply.ok) return reply;
    return record(reply.value) && isEngineId(reply.value.Id)
      ? adopt(client, reply.value.Id, request)
      : io("invalid container ID");
  }

  /** Wait until the keeper is ready, or until a process without a readiness signal has had time to fail. */
  async function settle(client: Client, target: Observed, { body, keeper }: Created): Promise<Outcome<void>> {
    const { id } = target;
    if (!keeper) {
      const signal = AbortSignal.timeout(settleMs);
      const exit = await client.open("wait", id, { method: "POST", path: `/containers/${id}/wait`, signal });
      if (exit.ok) await readJson(exit.value).catch(() => undefined);
      return ok(undefined);
    }
    const signal = AbortSignal.timeout(keeperReadyTimeoutMs);
    const [entry] = "Entrypoint" in body ? body.Entrypoint : [];
    const targets = body.HostConfig.Mounts.filter((m) => !m.ReadOnly).map((m) => m.Target);
    const run = execStreams();
    while (!signal.aborted) {
      const exec = await client.call("createExec", id, "POST", `/containers/${id}/exec`, {
        Cmd: [entry, "sh", "-c", readiness, "sh", ...targets],
        User: "User" in body ? body.User : undefined,
        Privileged: false,
        AttachStdin: false,
        AttachStdout: true,
        AttachStderr: true,
        Tty: false,
      });
      if (!exec.ok) break;
      if (!record(exec.value) || !isEngineId(exec.value.Id)) return io("invalid exec ID");
      const code = await run(async () => ok(client), {
        id: exec.value.Id,
        containerId: id,
        signal,
        onOutput: () => {},
        terminate: () => terminate(client, target, defaultStopMs),
      });
      if (!code.ok) break;
      if (code.value === 0) return ok(undefined);
      if (code.value === statusFailed) return readbackMismatch(id, "/proc/1/status");
      if (code.value === mountFailed) return readbackMismatch(id, "Mounts");
      await pause(50);
    }
    const seen = await look(client, id, target.labels);
    if (!seen.ok) return seen;
    return startFailed(id, { ...seen.value.exit, error: seen.value.exit.error ?? "the sandbox did not become ready" });
  }

  async function start(id: string, scope: ContainerScope): Promise<Outcome<void>> {
    const found = await owned(id, scope);
    if (!found.ok) return found;
    const { client, seen } = found.value;
    // The daemon keeps a container whose start failed as created, with an error.
    if (seen.state !== "created" || seen.exit.error !== null)
      return wrongState(id, "created", seen.state === "created" ? "failed" : seen.state);
    const request = created.get(id);
    if (!request) return unproved();
    const before = await verify(client, id, request, false);
    if (!before.ok) return before;
    const started = await client.call("start", id, "POST", `/containers/${id}/start`);
    if (!started.ok) return started;
    const settled = await settle(client, seen, request);
    const checked = settled.ok ? await verify(client, id, request, true) : settled;
    if (checked.ok) {
      request.verified = true;
      return ok(undefined);
    }
    const stopped = await terminate(client, seen, defaultStopMs);
    return stopped.ok ? checked : stopped;
  }

  async function remove(id: string, scope: ContainerScope, force: boolean, expected?: Labels): Promise<Outcome<void>> {
    const found = await owned(id, scope, expected);
    if (!found.ok) return found;
    const { client, seen } = found.value;
    if (seen.running && !force) return wrongState(id, "created | exited", seen.state);
    // Without force the daemon also refuses, in case it started since the inspection.
    const removed = await client.call("remove", id, "DELETE", `/containers/${id}?v=1${force ? "&force=1" : ""}`);
    if (!removed.ok) return removed;
    created.delete(id);
    return ok(undefined);
  }

  const unproved = () =>
    violation("unverified_container", "this connector instance has not verified the container, remove and recreate it");

  const operations: Operations = {
    async createSandbox(input) {
      // Read each field once. The translator then checks this copy, so later changes cannot apply.
      let request: SandboxCreateSpec;
      try {
        request = { ...input };
      } catch {
        return invalid("spec");
      }
      const body = await translator.sandbox(request);
      if (!body.ok) return body;
      const scope = labelScope(body.value.Labels);
      if (scope?.kind !== "sandbox") return invalid("scope");
      const { provider, profileClass, outputScanner: scanner, oneshotCommand } = request;
      const context = {
        kind: "sandbox",
        scope,
        provider,
        profileClass,
        hasOutputScanner: !!scanner,
      } as const;
      // Its own copy, so a later change by the caller cannot move the digests.
      const skills = structuredClone(request.skills);
      return create(body.value, { context, scanner, skills, keeper: oneshotCommand === undefined });
    },

    async createResource(input) {
      const body = await translator.resource(input);
      if (!body.ok) return body;
      const scope = labelScope(body.value.Labels);
      if (scope?.kind !== "resource") return invalid("scope");
      return create(body.value, {
        context: { kind: "resource", scope },
        scanner: undefined,
        skills: undefined,
        keeper: false,
      });
    },

    async reconcileContainer(operationId, input) {
      const labels = scopeLabels(instanceId, input);
      if (!labels.ok) return labels;
      const scope = labelScope(labels.value);
      if (!isSafeId(operationId)) return invalid("operationId");
      if (scope?.kind !== "sandbox" && scope?.kind !== "resource") return invalid("scope");
      const name = objectName(labels.value);
      const connection = await connect(options);
      if (!connection.ok) return connection;
      const client = connection.value;
      const result = await client.call("inspectContainer", name, "GET", `/containers/${name}/json`);
      if (!result.ok) return result.error.kind === "not_found" ? ok(null) : result;
      const id = record(result.value) && isEngineId(result.value.Id) ? result.value.Id : "";
      const key = requestKey(name, operationId);
      const request = unsettled.get(key) ?? created.get(id);
      const expected = request && { ...requestLabels(request), "factory.operation_id": operationId };
      // The container's own digest proves nothing. Without a request to compare, the caller repeats its create first.
      const found = expected && identify(instanceId, result.value, expected);
      if (!request || !found || !record(result.value)) return fail({ kind: "conflict", resource: "container", name });
      if (!created.has(id)) return adopt(client, id, request);
      unsettled.delete(key);
      const seen = observe({ ...found, raw: result.value });
      return seen.ok ? ok({ id, name, scope, imageId: seen.value.imageId }) : seen;
    },

    start,

    async exec(id, scope, input) {
      const found = await owned(id, scope);
      if (!found.ok) return found;
      const { client, seen } = found.value;
      if (!seen.running) return wrongState(id, "running", seen.state);
      const known = created.get(id);
      if (!known?.verified) return unproved();
      let request: typeof input;
      try {
        request = { ...input };
      } catch {
        return invalid("cmd");
      }
      const { context } = known;
      const handle = { id, name: seen.name, scope: context.scope, imageId: seen.imageId };
      const operationId = known.body.Labels["factory.operation_id"];
      const body = translator.exec({ status: "running", operationId, context, handle }, request);
      if (!body.ok) return body;
      if (request.signal?.aborted) return io("exec aborted");
      const reply = await client.call("createExec", id, "POST", `/containers/${id}/exec`, body.value);
      if (!reply.ok) return reply;
      if (!record(reply.value) || !isEngineId(reply.value.Id)) return io("invalid exec ID");
      const execId = reply.value.Id;
      return ok(
        startExec({
          id: execId,
          containerId: id,
          request,
          scanner: request.outputScanner ?? known.scanner,
          sleep: pause,
          oomBefore: seen.exit.oomKillSeen,
          sandbox: context.kind === "sandbox",
          stream: (stream) => execStreams()(async () => ok(client), stream),
          oomKilled: async () => {
            const now = await look(client, id, seen.labels);
            return now.ok ? ok(now.value.exit.oomKillSeen) : now;
          },
          ended: async () => (await execOutcome(client, execId, id)).ok,
          stop: (timeoutMs) => terminate(client, seen, timeoutMs),
        }),
      );
    },

    async wait(id, scope, opts) {
      const found = await owned(id, scope);
      if (!found.ok) return found;
      const { client, seen } = found.value;
      if (seen.state === "created") return wrongState(id, "running | exited", seen.state);
      if (!seen.running) return ok(seen.exit);
      const signal = opts?.signal;
      const path = `/containers/${id}/wait`;
      const waiting = await client.open("wait", id, { method: "POST", path, ...(signal && { signal }) });
      if (!waiting.ok) return waiting;
      const exit = await readJson(waiting.value).catch(() => io("wait interrupted"));
      if (!exit.ok) return exit;
      const now = await look(client, id, seen.labels);
      if (!now.ok) return now;
      return now.value.running ? wrongState(id, "exited", now.value.state) : ok(now.value.exit);
    },

    async stop(id, scope, opts) {
      const timeoutMs = opts?.timeoutMs ?? defaultStopMs;
      if (!(timeoutMs >= 0)) return invalid("timeoutMs");
      const found = await owned(id, scope);
      if (!found.ok) return found;
      const { client, seen } = found.value;
      if (!seen.running) return ok(seen.exit);
      const stopped = await terminate(client, seen, timeoutMs);
      if (!stopped.ok) return stopped;
      const now = await look(client, id, seen.labels);
      if (!now.ok) return now;
      return now.value.running
        ? fail({ kind: "termination_unconfirmed", id, reason: "the container is running again" })
        : ok(now.value.exit);
    },

    remove: (id, scope, opts) => remove(id, scope, opts?.force === true),

    async inspect(id, scope) {
      const found = await owned(id, scope);
      if (!found.ok) return found;
      const { raw: _raw, running: _running, ...info } = found.value.seen;
      return ok(info);
    },

    async logs(id, scope, opts: LogOptions = {}) {
      const query = new URLSearchParams({ stdout: "1", stderr: "1" });
      const { since, tail, follow, signal } = opts;
      if (since !== undefined) {
        if (!Number.isFinite(since) || since < 0) return invalid("since");
        query.set("since", String(since));
      }
      if (tail !== undefined) {
        if (!Number.isSafeInteger(tail) || tail < 0) return invalid("tail");
        query.set("tail", String(tail));
      }
      if (follow === true) query.set("follow", "1");
      const found = await owned(id, scope);
      if (!found.ok) return found;
      if (scope.kind === "sandbox")
        return fail({ kind: "unsupported", capability: "logs", reason: "sandbox output is never written to a log" });
      const path = `/containers/${id}/logs?${query}`;
      const reply = await found.value.client.open("logs", id, { method: "GET", path, ...(signal && { signal }) });
      return reply.ok ? ok<AsyncIterable<LogChunk>>(frames(reply.value.body)) : reply;
    },
  };
  /** Remove an orphan, if it is still the one whose labels were confirmed. */
  const reapContainer = (id: string, scope: ContainerScope, expected: Labels) => remove(id, scope, true, expected);
  return { ...operations, reapContainer };
}
