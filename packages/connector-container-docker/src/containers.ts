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
  carries,
  isEngineId,
  isSafeId,
  labelScope,
  objectName,
  ownedContainer,
  scopeLabels,
  violation,
} from "./ownership.ts";
import { invalid } from "./profile.ts";
import { type CreateBody, difference, type Observed, observe, type Translator } from "./readback.ts";
import { execStreams, frames } from "./stream.ts";
import type { DockerProfileOptions } from "./translate.ts";
import { type Client, connect, fail, io, type Outcome, ok, readJson, record } from "./transport.ts";

export interface ContainerOptions extends DockerProfileOptions {
  /** How long a new sandbox may take to become ready. Defaults to 5 seconds. */
  readonly keeperReadyTimeoutMs?: number;
}

type Context = Extract<ContainerState, { status: "running" }>["context"];

/** What this connector asked for. Without it a container's configuration cannot be proved. */
interface Created {
  readonly body: CreateBody;
  readonly context: Context;
  readonly scanner: SandboxCreateSpec["outputScanner"];
  /** The persistent keeper signals readiness. A one-shot command and a resource do not. */
  readonly keeper: boolean;
  readonly secrets: readonly string[];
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
// Runs before any agent exec: PID 1 is ready, its restrictions hold and its mounts are writable.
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
// Short values are common words. Redacting them would only hide the diagnosis.
const envSecrets = (env: readonly string[]) =>
  env.map((entry) => entry.slice(entry.indexOf("=") + 1)).filter((value) => value.length >= 8);
const isUncertain = (result: Outcome<unknown>) =>
  !result.ok && ["timeout", "io", "unavailable"].includes(result.error.kind);

export function containers(options: ContainerOptions, translator: Translator): Operations {
  const { instanceId, dataRoot, sensitiveValues = [], keeperReadyTimeoutMs = 5000 } = options;
  const created = new Map<string, Created>();
  // Creates whose reply was lost, by container name, until reconciliation finds or replaces them.
  const unsettled = new Map<string, Created>();

  const secretsOf = (id: string) => [...sensitiveValues, ...(created.get(id)?.secrets ?? [])];
  const open = (secrets: readonly string[]) => connect({ ...options, sensitiveValues: secrets });

  async function look(client: Client, id: string): Promise<Outcome<Observed>> {
    const result = await client.call("inspectContainer", id, "GET", `/containers/${id}/json`);
    if (!result.ok) return result;
    return record(result.value) ? observe(result.value, secretsOf(id)) : io("invalid container inspection");
  }

  /** Every operation on an existing container starts here. */
  async function owned(id: string, scope: ContainerScope) {
    const connection = await open(secretsOf(id));
    if (!connection.ok) return connection;
    const client = connection.value;
    const raw = await ownedContainer(client, instanceId, id, scope);
    if (!raw.ok) return raw;
    const seen = observe(raw.value, secretsOf(id));
    return seen.ok ? ok({ client, seen: seen.value }) : seen;
  }

  /** Stop, then kill. Only a read-back that shows no running process confirms either. */
  async function terminate(client: Client, id: string, timeoutMs: number): Promise<Outcome<CancelResult>> {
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
      const seen = await look(client, id);
      if (seen.ok && !seen.value.running) return ok({ terminated: true, method });
    }
    return fail({ kind: "termination_unconfirmed", id, reason: "the container may still be running" });
  }

  /** Compare the container, its host directories and, once running, its AppArmor profile with the request. */
  async function verify(
    client: Client,
    id: string,
    { body, context }: Created,
    running: boolean,
  ): Promise<Outcome<Observed>> {
    const seen = await look(client, id);
    if (!seen.ok) return seen;
    if (running && !seen.value.running) return startFailed(id, seen.value.exit);
    const field = difference(seen.value.raw, body);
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
    if (!running) return seen;
    const info = await client.call("info", "", "GET", "/info");
    if (!info.ok) return info;
    const has = record(info.value) ? securityOptions(info.value) : undefined;
    if (!has) return io("invalid Docker security options");
    const profile = body.HostConfig.SecurityOpt.includes("apparmor=sandbox-agy") ? "sandbox-agy" : "docker-default";
    return has("apparmor") && seen.value.raw.AppArmorProfile !== profile
      ? readbackMismatch(id, "AppArmorProfile")
      : seen;
  }

  /** Accept a container only if it matches its request. Otherwise remove it. */
  async function adopt(client: Client, id: string, name: string, request: Created) {
    const seen = await verify(client, id, request, false);
    if (seen.ok) {
      unsettled.delete(name);
      created.set(id, request);
      return ok({ id, name, scope: request.context.scope, imageId: seen.value.imageId });
    }
    // Losing the read-back proves nothing, so leave the container for reconciliation.
    if (isUncertain(seen)) return seen;
    const removed = await client.call("remove", id, "DELETE", `/containers/${id}?force=1&v=1`);
    if (!removed.ok && removed.error.kind !== "not_found") return removed;
    unsettled.delete(name);
    return seen;
  }

  async function create(body: CreateBody, details: Pick<Created, "context" | "scanner" | "keeper">) {
    const values = envSecrets(body.Env);
    const request: Created = { ...details, body, secrets: values, verified: false };
    const labels = scopeLabels(instanceId, details.context.scope);
    if (!labels.ok) return labels;
    const name = objectName(labels.value);
    const connection = await open([...sensitiveValues, ...values]);
    if (!connection.ok) return connection;
    const client = connection.value;
    const reply = await client.call("createContainer", body.Image, "POST", `/containers/create?name=${name}`, body);
    if (reply.ok && record(reply.value) && isEngineId(reply.value.Id)) {
      unsettled.set(name, request);
      return adopt(client, reply.value.Id, name, request);
    }
    if (reply.ok || isUncertain(reply)) unsettled.set(name, request);
    if (reply.ok) return io("invalid container ID");
    return reply.error.kind === "conflict" ? fail({ ...reply.error, name }) : reply;
  }

  /** Wait until the keeper is ready, or until a process without a readiness signal has had time to fail. */
  async function settle(client: Client, id: string, { body, keeper }: Created): Promise<Outcome<void>> {
    if (!keeper) {
      const signal = AbortSignal.timeout(settleMs);
      const exit = await client.open("wait", id, { method: "POST", path: `/containers/${id}/wait`, signal });
      if (exit.ok) await readJson(exit.value).catch(() => undefined);
      return ok(undefined);
    }
    const signal = AbortSignal.timeout(keeperReadyTimeoutMs);
    const [entry] = "Entrypoint" in body ? body.Entrypoint : [];
    const targets = body.HostConfig.Mounts.map((m) => m.Target);
    const run = execStreams(sensitiveValues);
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
        terminate: () => terminate(client, id, defaultStopMs),
      });
      if (!code.ok) break;
      if (code.value === 0) return ok(undefined);
      if (code.value === statusFailed) return readbackMismatch(id, "/proc/1/status");
      if (code.value === mountFailed) return readbackMismatch(id, "Mounts");
      await sleep(50);
    }
    const seen = await look(client, id);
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
    const settled = await settle(client, id, request);
    const checked = settled.ok ? await verify(client, id, request, true) : settled;
    if (checked.ok) {
      request.verified = true;
      return ok(undefined);
    }
    const stopped = await terminate(client, id, defaultStopMs);
    return stopped.ok ? checked : stopped;
  }

  const unproved = () =>
    violation("unverified_container", "this connector instance has not verified the container, remove and recreate it");

  return {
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
      const { provider, profileClass, authMode, outputScanner: scanner, oneshotCommand } = request;
      const context = {
        kind: "sandbox",
        scope,
        provider,
        profileClass,
        authMode,
        hasOutputScanner: !!scanner,
      } as const;
      return create(body.value, { context, scanner, keeper: oneshotCommand === undefined });
    },

    async createResource(input) {
      const body = await translator.resource(input);
      if (!body.ok) return body;
      const scope = labelScope(body.value.Labels);
      if (scope?.kind !== "resource") return invalid("scope");
      return create(body.value, { context: { kind: "resource", scope }, scanner: undefined, keeper: false });
    },

    async reconcileContainer(operationId, input) {
      const labels = scopeLabels(instanceId, input);
      if (!labels.ok) return labels;
      const scope = labelScope(labels.value);
      if (!isSafeId(operationId)) return invalid("operationId");
      if (scope?.kind !== "sandbox" && scope?.kind !== "resource") return invalid("scope");
      const name = objectName(labels.value);
      const connection = await open(sensitiveValues);
      if (!connection.ok) return connection;
      const client = connection.value;
      const result = await client.call("inspectContainer", name, "GET", `/containers/${name}/json`);
      if (!result.ok) return result.error.kind === "not_found" ? ok(null) : result;
      const seen = record(result.value) ? observe(result.value, sensitiveValues) : io("invalid container inspection");
      if (!seen.ok) return seen;
      const { id, imageId, labels: actual } = seen.value;
      const request = unsettled.get(name);
      const digest = request?.body.Labels["factory.spec_digest"] ?? actual["factory.spec_digest"];
      if (
        !carries(actual, { ...labels.value, "factory.operation_id": operationId }) ||
        actual["factory.spec_digest"] !== digest
      )
        return fail({ kind: "conflict", resource: "container", name });
      return request && !created.has(id) ? adopt(client, id, name, request) : ok({ id, name, scope, imageId });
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
      const secrets = [...secretsOf(id), ...envSecrets(body.value.Env)];
      const connection = await open(secrets);
      if (!connection.ok) return connection;
      const reply = await connection.value.call("createExec", id, "POST", `/containers/${id}/exec`, body.value);
      if (!reply.ok) return reply;
      if (!record(reply.value) || !isEngineId(reply.value.Id)) return io("invalid exec ID");
      const execId = reply.value.Id;
      return ok(
        startExec({
          id: execId,
          containerId: id,
          request,
          scanner: request.outputScanner ?? known.scanner,
          oomBefore: seen.exit.oomKillSeen,
          sandbox: context.kind === "sandbox",
          stream: (stream) => execStreams(secrets)(async () => connection, stream),
          oomKilled: async () => {
            const now = await look(client, id);
            return now.ok ? ok(now.value.exit.oomKillSeen) : now;
          },
          ended: async () => {
            const now = await client.call("inspectExec", execId, "GET", `/exec/${execId}/json`);
            return now.ok && record(now.value) && now.value.Running === false;
          },
          stop: (timeoutMs) => terminate(client, id, timeoutMs),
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
      const now = await look(client, id);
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
      const stopped = await terminate(client, id, timeoutMs);
      if (!stopped.ok) return stopped;
      const now = await look(client, id);
      return now.ok ? ok(now.value.exit) : now;
    },

    async remove(id, scope, opts) {
      const found = await owned(id, scope);
      if (!found.ok) return found;
      const { client, seen } = found.value;
      const force = opts?.force === true;
      if (seen.running && !force) return wrongState(id, "created | exited", seen.state);
      // Without force the daemon also refuses, in case it started since the inspection.
      const removed = await client.call("remove", id, "DELETE", `/containers/${id}?v=1${force ? "&force=1" : ""}`);
      if (!removed.ok) return removed;
      created.delete(id);
      return ok(undefined);
    },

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
}
