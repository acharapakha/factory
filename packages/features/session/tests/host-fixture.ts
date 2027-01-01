import { expect } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type AssemblyReceipt,
  type BindRunTokenRequest,
  type LaunchContent,
  registerActivities,
  type SessionProbeResult,
  type TurnExecution,
  validateFence,
  validateLogicalTurn,
} from "@acharapakha/factory-contracts";
import { digest, digestBytes, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import {
  createSessionHost,
  type Pins,
  type SessionHostOptions,
  type Values,
} from "@acharapakha/factory-features/session/activities/host";
import type { SandboxCreateSpec } from "@acharapakha/factory-ports/container-runtime";
import {
  RuntimeFault,
  type SessionHandle,
  type SessionSpec,
  type TurnInput,
} from "@acharapakha/factory-ports/worker-runtime";
import { runGit } from "./git.ts";

let cleanups = new AsyncDisposableStack();

export function closeHostFixtures() {
  const pending = cleanups.move();
  cleanups = new AsyncDisposableStack();
  return pending.disposeAsync();
}

export const hash = (s: string) => digestBytes(Buffer.from(s));
export const email = "private@example.invalid";
export const secondEmail = "other@example.invalid";
export const raw = "private assistant text";
export function turn(seq: number) {
  const value = { projectId: "p-1", assignmentId: "assignment", logicalTurnSeq: seq };
  if (!validateLogicalTurn(value)) expect.unreachable();
  return value;
}
function attempt(generation: number) {
  const value = { runId: "run-1", attemptId: `attempt-${generation}`, generation };
  if (!validateFence(value)) expect.unreachable();
  return value;
}
const fence = attempt(1);
export const scope = { projectId: turn(1).projectId, assignmentId: turn(1).assignmentId, runId: fence.runId };
export const teardown = { ...scope, fence, sessionId: "session" };
export const text = { objective: "private objective", messages: [] };
export const execution: TurnExecution = {
  logicalTurn: turn(1),
  fence,
  batchId: "batch",
  objectiveRef: "work",
  deliveryIds: [],
  possiblySeen: false,
  turnContentDigest: digest(text),
};
export const lookup = {
  projectId: scope.projectId,
  runId: scope.runId,
  logicalTurn: execution.logicalTurn,
  originalAttemptId: fence.attemptId,
  fence: attempt(2),
};

export const launchDigest = (launch: LaunchContent) => digest(launch as unknown as JsonValue);

export function fixtureHost(existingRoot?: string, target = execution, provider = "claude", cleanup = cleanups) {
  const {
    fence,
    logicalTurn: { projectId, assignmentId },
  } = target;
  const scope = { projectId, assignmentId, runId: fence.runId };
  const root = existingRoot ?? realpathSync(mkdtempSync(join(tmpdir(), "host-test-")));
  // A write that a test held back can still land in the folder while it is removed.
  if (!existingRoot)
    cleanup.defer(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 }));
  const workspace = join(root, "work");
  const skills = join(root, "skills");
  const image = "sandbox-base:local";
  const profile = { model: "claude-haiku-5-5", effort: "low" };
  const launch: LaunchContent = { ...profile, sandboxImageDigest: hash("image"), skills: [], rules: "Use the tools." };
  const receipt: AssemblyReceipt = {
    ...scope,
    ...fence,
    sessionId: "session",
    provider,
    authorityCeilingRef: "ceiling",
    assemblyDigest: hash("assembly"),
    launchContentDigest: launchDigest(launch),
  };
  const pins: Pins = {
    provider,
    adapterVersion: "adapter",
    cliVersion: "2.1.356",
    cliDigest: hash("program"),
    configDigest: hash("settings"),
    expectedTools: [],
  };
  const steps: string[] = [];
  const specs: SessionSpec<Values>[] = [];
  const inputs: TurnInput<Values>[] = [];
  const sandboxes: SandboxCreateSpec[] = [];
  const errors: string[] = [];
  const advice: (string | undefined)[] = [];
  const released: string[] = [];
  const kept: string[] = [];
  const state: {
    bound?: BindRunTokenRequest;
    token?: string;
    check?: SessionProbeResult["outcome"];
    /** Changes the evidence of a check. */
    evidence?: Partial<NonNullable<SessionProbeResult["evidence"]>>;
    /** What the check throws. */
    checkFault?: Error;
    /** What reading the installed program throws. */
    pinsFault?: Error;
    head?: string;
    turn?: SessionHandle<Values>["turn"];
    processInfo?: SessionHandle<Values>["processInfo"];
    reply?: string;
    /** Part of the program's output was not read. */
    unread?: boolean;
    /** The stream stops without the event that a handle always ends with. */
    cut?: boolean;
    /** What the runtime answers to a resume. */
    resumeFault?: string;
    interrupted?: () => void;
    pauseForRemark?: () => boolean;
  } = {};
  const exit = { exitCode: 0, oomKillSeen: false, error: null };
  const firstProfile = () => Object.keys(options.profiles)[0] ?? "";
  const options: SessionHostOptions = {
    root,
    hostId: "host-one",
    projectId: scope.projectId,
    handoffs: async () => [],
    keepQuestion: async () => true,
    profiles: { profile: { ...profile, provider, providerAccountRef: "account" } },
    accountKind: "cli_login",
    accountEmails: [email, secondEmail],
    gatewayUrl: "http://127.0.0.1:8080/mcp/v1",
    factoryTools: ["record_evidence"],
    image,
    createRuntime({ tools, runToken, checkFolder }) {
      cleanup.defer(() => rmSync(checkFolder, { recursive: true, force: true }));
      pins.expectedTools = [...tools];
      const start = async (spec: SessionSpec<Values>): Promise<SessionHandle<Values>> => {
        specs.push(spec);
        const release = await runToken(spec.fence, new AbortController().signal);
        state.token = await release();
        const answer =
          state.turn ??
          async function* () {
            yield { type: "session.started", nativeSessionId: "native", cliVersion: pins.cliVersion };
            yield { type: "assistant.text", text: state.reply ?? raw };
            yield { type: "turn.completed", stopReason: "end" };
          };
        return {
          ...(state.processInfo && { processInfo: state.processInfo }),
          pauseForRemark: () => state.pauseForRemark?.() === true,
          unread: () => state.unread === true,
          async *turn(input) {
            inputs.push(input);
            let ended = false;
            for await (const event of answer(input)) {
              ended = ["turn.completed", "turn.limit", "error"].includes(event.type);
              yield event;
            }
            if (!ended && !state.cut) yield { type: "error", errorClass: "transient", detail: "interrupted_stop" };
          },
          close: async () => {
            steps.push("close");
          },
          interrupt: async () => {
            steps.push("interrupt");
            state.interrupted?.();
          },
        };
      };
      return {
        start,
        resume: async (ref, spec) => {
          if (ref.nativeSessionId !== "native") expect.unreachable();
          if (state.resumeFault) throw new RuntimeFault("fatal", state.resumeFault);
          steps.push("resume");
          return start(spec);
        },
        sessionRef: (nativeSessionId) => ({
          nativeSessionId,
          project: scope.projectId,
          assignment: scope.assignmentId,
          promptDigest: hash(specs.at(-1)?.prompt ?? ""),
          ...pins,
        }),
        pins: async () => {
          if (state.pinsFault) throw state.pinsFault;
          return structuredClone(pins);
        },
        provider,
        capabilities: () => ({ runsOn: "host", resume: true }),
        health: async () => ({ status: "ready", checkId: "check" }),
        probe: async ({ requestId, projectId, profileId, probeGeneration }) => {
          const base = { requestId, projectId, profileId, probeGeneration };
          if (state.checkFault) throw state.checkFault;
          return state.check && !state.evidence
            ? { ...base, outcome: state.check }
            : {
                ...base,
                outcome: state.check ?? "isolated",
                evidence: {
                  ...pins,
                  projectId,
                  profileId,
                  probeGeneration,
                  at: "2026-01-01T00:00:00.000Z",
                  positiveControl: "detected",
                  reportedTools: [...tools],
                  routeResults: {
                    fileRead: "blocked",
                    shell: "blocked",
                    web: "blocked",
                    patch: "blocked",
                    attachment: "blocked",
                    projectRules: "blocked",
                    hooks: "blocked",
                    toolServers: "blocked",
                    skills: "blocked",
                    environment: "blocked",
                    memory: "blocked",
                  },
                  ...state.evidence,
                },
              };
        },
      };
    },
    containers: {
      inspectImage: async () =>
        ok({ id: launch.sandboxImageDigest, repoDigests: [], os: "linux", architecture: "arm64" }),
      createNetwork: async ({ scope }) => ok({ id: "network", scope, name: "network" }),
      inspectNetwork: async () =>
        ok({
          id: "network",
          name: "network",
          internal: true,
          isolatedGateway: true,
          endpoints: [{ containerId: "proxy", ipv4: "172.19.0.2" }],
          labels: {},
        }),
      connectNetwork: async () => {
        steps.push("connect");
        return ok(undefined);
      },
      disconnectNetwork: async () => {
        steps.push("disconnect");
        return ok(undefined);
      },
      createSandbox: async (spec) => {
        // The connector takes no empty list: a run without skills names none.
        if (spec.skills?.length === 0) return err({ kind: "invalid_spec", field: "skills", reason: "empty" });
        sandboxes.push(spec);
        const id = spec.oneshotCommand ? "empty" : "sandbox";
        steps.push(id);
        return ok({ scope: spec.scope, id, name: id, imageId: launch.sandboxImageDigest });
      },
      start: async () => ok(undefined),
      wait: async () => ok(exit),
      stop: async () => {
        steps.push("stop");
        return ok(exit);
      },
      remove: async (id, _scope, opts) => {
        if (!opts?.force) expect.unreachable();
        steps.push(`remove-${id}`);
        return ok(undefined);
      },
      removeNetwork: async () => {
        steps.push("network");
        return ok(undefined);
      },
      listManaged: async () => ok({ containers: [], networks: [] }),
      exec: async (_id, _scope, { argv }) => {
        async function* bytes() {
          if (argv[0] === "git" && state.head) yield Buffer.from(state.head);
        }
        return ok({
          id: "exec",
          stdout: bytes(),
          stderr: (async function* () {})(),
          wait: async () => ok({ exitCode: 0, oomKilledDuringExec: false }),
          cancel: async () => ok({ terminated: true, method: "container_stop" }),
        });
      },
    },
    workspace: {
      capabilities: () => ({ port: "workspace", connector: "fake" }),
      prepare: async ({ repository }) => {
        mkdirSync(skills, { recursive: true });
        return ok({ home: root, skills, workspace: repository ? workspace : null });
      },
      remove: async () => {
        steps.push("workspace");
        rmSync(workspace, { force: true, recursive: true });
        return ok(undefined);
      },
    },
    repository: async () => ({ path: workspace, hosts: [] }),
    skill: async () => [],
    readLaunch: async () => ({
      ...pins,
      receipt,
      profileId: firstProfile(),
      content: launch,
      factoryTools: ["record_evidence"],
    }),
    readTurn: async (input) => ({ execution: input, content: text }),
    original: async ({ originalAttemptId }) => {
      expect(originalAttemptId, "another attempt held the turn").toBe(fence.attemptId);
      return { batchId: execution.batchId, turnContentDigest: execution.turnContentDigest };
    },
    binding: async (request) =>
      state.bound && JSON.stringify(state.bound) === JSON.stringify(request) ? "bound" : "unbound",
    output: () => ({
      runGit,
      store: { list: async () => ok([]), get: async (name) => err({ kind: "not_found", name }) },
      scanner: { scan: async () => ok([]) },
      rotated: () => [Buffer.from("previous-bearer")],
      release: async (_kind, bytes) => {
        released.push(Buffer.from(bytes).toString());
      },
      contain: async (reason) => {
        errors.push(reason);
      },
    }),
    facts: async () => ({ stagedRequests: [], failureObservations: [] }),
    used: async () => true,
    allowance: async () => "allow",
    policy: async () => ({
      branch: "task",
      labels: { sensitive: false, sSources: [], untrusted: true, uSources: ["run"] },
      diffRef: "diff",
      protectedPaths: [".github/**"],
      maskedPaths: [],
      contractTests: [],
      amendedTests: [],
      poc: [],
    }),
    stage: async () => {
      steps.push("stage");
    },
    keepArtifact: async (bytes) => {
      kept.push(Buffer.from(bytes).toString());
    },
    progress: () => {},
    report: (code, next) => {
      errors.push(code);
      advice.push(next);
    },
  };
  async function open(probe = true) {
    receipt.launchContentDigest = launchDigest(launch);
    const host = await createSessionHost(options);
    const calls = registerActivities(host.activities);
    async function check(probeGeneration = 1, profileId = firstProfile(), before = () => {}) {
      const read = await host.pins(profileId);
      before();
      return calls["session.probe.v1"]({
        ...read,
        projectId: receipt.projectId,
        profileId,
        requestId: "probe",
        probeGeneration,
        trigger: probeGeneration === 1 ? "probe_started" : "material_change",
      });
    }
    if (probe) if ((await check()).outcome !== "isolated") expect.unreachable();
    async function ready() {
      const result = await calls["session.provision.v1"](receipt);
      if (result.variant !== "ready") expect.unreachable(JSON.stringify(result));
      state.bound = {
        projectId: receipt.projectId,
        fence: result.fence,
        assemblyDigest: receipt.assemblyDigest,
        tokenHash: result.tokenHash,
      };
      return result;
    }
    return {
      calls,
      pins: host.pins,
      stopping: host.stopping,
      observeAgents: host.observeAgents,
      retryUsage: host.retryUsage,
      check,
      ready,
      run: calls["session.runTurn.v1"],
      end: () => calls["session.teardown.v1"]({ ...scope, fence, sessionId: "session" }),
      read: () => calls["session.readJournal.v1"](lookup),
    };
  }
  return {
    root,
    workspace,
    steps,
    options,
    state,
    errors,
    advice,
    specs,
    inputs,
    sandboxes,
    released,
    kept,
    pins,
    launch,
    receipt,
    open,
  };
}

type Served = Pick<ReturnType<typeof fixtureHost>, "specs" | "state">;
export const callTool = (f: Served, command: string) =>
  askTools(f, "tools/call", { name: "run", arguments: { command } });

export const askTools = (f: Served, method: string, params?: object) =>
  postTools(f, JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }));

export async function postTools(f: Served, body: string | Uint8Array<ArrayBuffer>) {
  const url = f.specs[0]?.workspaceToolsUrl;
  if (!url) expect.unreachable();
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${f.state.token}`, "content-type": "application/json" },
    body,
  });
  return response.text();
}
