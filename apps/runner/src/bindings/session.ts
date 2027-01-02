import { randomInt, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import { dockerRuntime } from "@acharapakha/factory-connectors/container-docker";
import { checkMachine } from "@acharapakha/factory-connectors/machine-seatbelt";
import { agyProvider } from "@acharapakha/factory-connectors/runtime-agy";
import { claudeProvider } from "@acharapakha/factory-connectors/runtime-claude";
import { codexProvider } from "@acharapakha/factory-connectors/runtime-codex";
import { workspaceClone } from "@acharapakha/factory-connectors/workspace-clone";
import { type Digest, type ProjectId, registerActivities, toolCatalogue } from "@acharapakha/factory-contracts";
import { canonicalJson, digestBytes, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { contentReaders } from "@acharapakha/factory-features/messaging/activities/host";
import {
  checkedProfile,
  createSessionHost,
  liveAnswers,
  type Pins,
  readAccountEmails,
  removeEndedMirrors,
  removeEndedRounds,
  removeEndedWork,
  type SessionHostOptions,
  type ShortQuestion,
  type Values,
} from "@acharapakha/factory-features/session/activities/host";
import { MIN_VALUE_BYTES, openScanner } from "@acharapakha/factory-platform/scan";
import { readSkill } from "@acharapakha/factory-platform/skills";
import type { ProviderConnector, ProviderOpen, QuestionFailure } from "@acharapakha/factory-ports/worker-runtime";
import { projectImages } from "./environment.ts";
import { type MachineHost, machineHost } from "./machine.ts";
import { sandboxNetwork } from "./network.ts";
import type { HostSettings } from "./runner.ts";
import { openTestRunner, recoverReproductions } from "./test-runner.ts";
import type { runnerTracing } from "./tracing.ts";

const SERVED_TOOLS = [
  "checkpoint",
  "evidence_read",
  "get_work_context",
  "own_tool",
  "pipeline_ask",
  "pipeline_read",
  "record_evidence",
];

type Asked = Pick<ProviderConnector<unknown>, "ask" | "chat">;

/** One short question. With `conversation` its agent can be told more, if its program can take the conversation up. */
export async function askShortly(
  { program, ask, chat }: { program: string; ask: NonNullable<Asked["ask"]>; chat?: Asked["chat"] },
  { rules, text, conversation, onFailure }: ShortQuestion,
  timeoutMs: number,
  signal: AbortSignal,
) {
  const input = { rules, text, ...(onFailure && { onFailure }) };
  if (!conversation || !chat) return ask(program, input, timeoutMs, signal);
  let said = await chat(program, input, timeoutMs, signal);
  conversation.goOn = async (text, timeoutMs, signal) => {
    // Without it the program would start a new conversation, and another agent would answer.
    const continuation = said?.continuation;
    if (!continuation) return undefined;
    said = await chat(program, { rules, text, continuation }, timeoutMs, signal);
    return said?.text;
  };
  return said?.text;
}

type QuestionProgram = Parameters<typeof askShortly>[0] & { id: string };

const failureKinds: readonly QuestionFailure[] = [
  "auth",
  "transient",
  "adapter_incompatible",
  "fatal",
  "timeout",
  "aborted",
  "output_limit",
  "program_exit",
  "provider_error",
  "provider_unavailable",
  "invalid_answer",
  "no_answer",
  "cleanup_failed",
  "unexpected",
];

export async function askWithRetry(
  programs: readonly QuestionProgram[],
  question: ShortQuestion,
  timeoutMs: number,
  signal: AbortSignal,
  first = programs.length ? randomInt(programs.length) : 0,
) {
  const preferred = programs[first];
  const alternate = programs.find(({ id }) => id !== preferred?.id);
  const started = performance.now();
  let kind: QuestionFailure = programs.length ? "timeout" : "provider_unavailable";
  for (const [attempt, program] of [preferred, alternate ?? preferred].entries()) {
    const remaining = Math.floor(timeoutMs - (performance.now() - started));
    if (!program || signal.aborted || remaining <= 0) break;
    const budget = Math.max(1, attempt === 0 ? Math.floor(remaining / 2) : remaining);
    const late = AbortSignal.timeout(budget);
    const deadline = AbortSignal.any([signal, late]);
    const conversation: ShortQuestion["conversation"] = question.conversation && {};
    const failure: { kind?: QuestionFailure } = {};
    try {
      const answer = await askShortly(
        program,
        {
          ...question,
          ...(conversation && { conversation }),
          onFailure: (reported) => {
            if (failureKinds.includes(reported)) failure.kind = reported;
          },
        },
        budget,
        deadline,
      );
      if (!deadline.aborted && answer?.trim()) {
        failure.kind = "invalid_answer";
        await question.accept?.(answer);
        if (!deadline.aborted) {
          if (question.conversation && conversation?.goOn) question.conversation.goOn = conversation.goOn;
          return answer;
        }
      }
    } catch {
      failure.kind ??= "unexpected";
    }
    kind = failure.kind ?? "no_answer";
    if (kind === "cleanup_failed") break;
    if (late.aborted) kind = "timeout";
  }
  question.onFailure?.(signal.aborted && kind !== "cleanup_failed" ? "aborted" : kind);
  return undefined;
}

export class ProgramCheckFailed extends Error {}

/** A ticket is open or may be. The rest of the factory can go on without the runner. */
export class NoAgent extends Error {}

/** Reads a short file that only this user may read. The error names the place and never the content. */
async function privateText(path: string, missing: string): Promise<string> {
  const info = await lstat(path).catch(() => undefined);
  const text = info?.isFile() && info.size <= 4096 ? await readFile(path, "latin1") : "";
  if (!text) throw new Error(`${missing} (${path})`);
  if (info?.uid !== process.getuid?.() || ((info?.mode ?? 0) & 0o7777) !== 0o600)
    throw new Error(`Only you may read ${path}. Run: chmod 600 '${path}'`);
  if (text.length < MIN_VALUE_BYTES) throw new Error(`${path} must hold at least ${MIN_VALUE_BYTES} bytes`);
  return text;
}

const runnerKey = async (path: string) =>
  (await privateText(path, "The runner has no key for the API")).replace(/\n$/, "");

/** Only a definite "no" from every configured project lets the whole factory stop. */
export async function runnerStopped(
  live: HostSettings["live"],
  projectIds: readonly ProjectId[],
  why: string,
  api: (options: Parameters<typeof liveAnswers>[0]) => Pick<ReturnType<typeof liveAnswers>, "open"> = liveAnswers,
  wait: (ms: number) => Promise<void> = pause,
) {
  const key = await runnerKey(live.keyFile).catch(() => undefined);
  async function openWork(projectId: ProjectId) {
    if (!key) return undefined;
    for (let left = 3; ; ) {
      try {
        return await api({ url: live.url, key, projectId }).open({ projectId });
      } catch {
        left -= 1;
        if (left === 0) return undefined;
        await wait(1_000);
      }
    }
  }
  const open = await Promise.all(projectIds.map(openWork));
  if (open.includes(true)) return new NoAgent(`${why} You can still see and cancel the open ticket`);
  if (open.includes(undefined)) return new NoAgent(`${why} It could not be found out whether a ticket is open`);
  return new Error(why);
}

/** Loopback runners share the host's monotonic clock, even across a process restart. */
export async function checkReports(
  live: HostSettings["live"],
  ids: readonly ProjectId[],
  report: (line: string) => void,
  api: (options: Parameters<typeof liveAnswers>[0]) => Pick<ReturnType<typeof liveAnswers>, "checked"> = liveAnswers,
) {
  const runnerStart = Number(process.hrtime.bigint() / 1000n);
  const key = await runnerKey(live.keyFile);
  async function project(projectId: ProjectId) {
    const passed = new Map<string, Digest>();
    let sequence = 0;
    let connected = false;
    let pending = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    function replace(pins: Digest[], stopping = false) {
      clearTimeout(timer);
      pending.abort();
      pending = new AbortController();
      const { signal } = pending;
      const answers = api({ url: live.url, key, projectId, signal, timeoutMs: connected ? 10_000 : 1_000 });
      let confirmed: boolean | undefined;
      async function send() {
        try {
          await answers.checked({ projectId, runnerStart, sequence: ++sequence, passed: pins });
          if (signal.aborted || stopping) return;
          if (!confirmed && connected)
            report(
              pins.length
                ? `API confirmed program checks for ${projectId}: ${pins.length} passed.`
                : `No program checks remain for ${projectId}. New tickets are closed.`,
            );
          confirmed = true;
          // An API restart loses its in-memory passes.
          if (pins.length) timer = setTimeout(send, 60_000).unref();
        } catch {
          if (signal.aborted || stopping) return;
          if (connected && confirmed !== false)
            report(`Waiting for the API to confirm program checks for ${projectId}. Retrying.`);
          confirmed = false;
          timer = setTimeout(send, 5_000).unref();
        }
      }
      return send();
    }
    // Withdraw the previous report before reading the programs.
    await replace([]);
    return {
      passed,
      connect() {
        connected = true;
        void replace([...passed.values()]);
      },
      invalidate(id: string) {
        if (passed.delete(id) && connected) void replace([...passed.values()]);
      },
      stop() {
        connected = false;
        return replace([], true);
      },
    };
  }
  return new Map(await Promise.all(ids.map(async (id) => [id, await project(id)] as const)));
}

export type CheckReports = Awaited<ReturnType<typeof checkReports>>;

type ObserverOptions = { url: string; key: string; projectId: ProjectId };
type Observer = NonNullable<SessionHostOptions["observer"]> &
  AsyncDisposable & { postMessage(options: ObserverOptions): void };

function startObserver() {
  return new Worker(new URL("./observer.ts", import.meta.url));
}

export type OwnRuntime = ProviderOpen<Values>;

interface SessionDependencies {
  checkMachine?: typeof checkMachine;
  onStop?: (notify: () => Promise<void>) => void;
  scanner?: typeof openScanner;
  createHost?: typeof createSessionHost;
  observer?: () => Observer;
}

function observe(options: ObserverOptions, opening: AsyncDisposableStack, start: () => Observer) {
  try {
    const observer = opening.use(start());
    observer.postMessage(options);
    return { observer };
  } catch {
    return {};
  }
}

export function projectSession({ dataRoot, maxSessions, live }: HostSettings, projectId: ProjectId, key: string) {
  return {
    root: join(dataRoot, projectId, "host"),
    maxSessions,
    projectId,
    answers: liveAnswers({ url: live.url, key, projectId }),
  };
}

/**
 * Opens the session host of one project on this machine and checks each configured profile before any work is taken.
 * The values that no output may contain are the run's token with its digest, the runner's key and all known
 * account addresses. A sandbox gets no secret, so there is no secret store to read.
 */
export async function openSessionHost(
  settings: HostSettings,
  projectId: ProjectId,
  hostId: string,
  report: (line: string) => void,
  checks?: CheckReports,
  lifetime?: AsyncDisposableStack,
  tracing?: ReturnType<typeof runnerTracing>,
  dependencies: SessionDependencies = {},
  ownProviders: readonly { connector: ProviderConnector<OwnRuntime>; program: string }[] = [],
  held = false,
) {
  const { dataRoot, live, proxy, image, claudeProgram, ownRoot } = settings;
  const accountEmails = await readAccountEmails(settings.accountFile);
  const key = await runnerKey(live.keyFile);
  if (key.length < MIN_VALUE_BYTES) throw new Error(`${live.keyFile} must hold at least ${MIN_VALUE_BYTES} bytes`);
  const { answers, root, ...session } = projectSession(settings, projectId, key);
  const reports = checks?.get(projectId);
  const passed = reports?.passed ?? new Map<string, Digest>();

  const files = fsArtifactStore({ root: join(dataRoot, "artifacts") });
  const stored = await files.health();
  if (stored.status !== "ok") throw new Error("The file store in FACTORY_DATA_ROOT can't be used");
  const readers = contentReaders(files);
  const scanner = await (dependencies.scanner ?? openScanner)({ binaryPath: settings.scanner });
  if (!scanner.ok) throw new Error(`The scanner is not available: ${scanner.error.kind}`);
  const sandbox: Pick<SessionHostOptions, "proxy"> & { machine?: MachineHost } = {};
  let container: string | undefined;
  if (settings.environment?.run === "machine") {
    const reason = await (dependencies.checkMachine ?? checkMachine)();
    if (reason) throw new Error(reason);
    const text = proxy?.portFile && (await readFile(proxy.portFile, "utf8").catch(() => "")).trim();
    if (!proxy || !text || !/^[1-9]\d{0,4}$/.test(text) || Number(text) > 65535)
      throw new Error("The local proxy port is unknown. Start the proxy first.");
    if (!settings.factoryHome) throw new Error("The factory's folder is unknown. Set FACTORY_HOME.");
    sandbox.proxy = { port: Number(text), settingsFile: proxy.settingsFile };
    sandbox.machine = machineHost({
      path: process.env.PATH ?? "",
      home: homedir(),
      ...(settings.environment.readable && { readable: settings.environment.readable }),
      private: [settings.factoryHome, dataRoot, dirname(proxy.settingsFile)],
    });
    const named = settings.environment.readable?.join(", ");
    report(`Project ${projectId} runs the commands of its agents on this computer, without a container.`);
    report(
      `They can read the ticket's checkout, the system and developer tools, Homebrew without its etc and var, and ${named ?? "nothing else you named"}.`,
    );
    report("They have none of your logins, so a tool or a private registry that needs one fails.");
    report(
      "An agent that writes code can't call a server it starts itself. A test that reproduces a bug can reach every program here that listens on a port from 49152 up.",
    );
  } else if (proxy) {
    container = (await readFile(proxy.idFile, "utf8").catch(() => "")).trim();
    if (!container) throw new Error("The proxy's container is not known. Start the proxy first");
    sandbox.proxy = { containerId: container, settingsFile: proxy.settingsFile };
  }
  const docker = {
    dataRoot,
    socketPath: settings.dockerSocket,
    // A runner that starts again finds the containers of the one before by this name.
    instanceId: `factory-${hostId}`,
    profileDir: fileURLToPath(new URL("../../../../images/sandbox-base", import.meta.url)),
    ...(container && { proxyContainerId: container }),
  };
  const runtime = (approved: string) =>
    dockerRuntime({ ...docker, imagePolicy: { mode: "manifest", approvedDigests: { "sandbox-base": [approved] } } });
  const images = projectImages(settings, root, readers, runtime, report);
  const pinnedNetwork = proxy?.internet
    ? await sandboxNetwork(proxy, projectId).catch((error: Error) => {
        report(error.message);
        throw error;
      })
    : undefined;
  const containers = runtime(image);
  if (!containers.ok) throw new Error(`The container settings are not valid: ${containers.error.kind}`);

  if (!held) await recoverReproductions(containers.value, dataRoot, projectId, hostId, sandbox.machine);

  async function put(bytes: Uint8Array) {
    const kept = await files.put(projectId, bytes, digestBytes(bytes));
    if (!kept.ok) throw new Error(`The file store refused a file: ${kept.error.kind}`);
  }
  /**
   * A reproduction runs after the session that wrote its test, perhaps beside others. The newest digests stay protected
   * there, outside session scans.
   */
  const digests = new Set<string>();
  // Project setup records the same account for profiles that use the same login.
  const profiles = Object.fromEntries(
    Object.entries(settings.profiles).map(
      ([id, profile]) =>
        [
          id,
          {
            ...profile,
            providerAccountRef: profile.provider === "claude" ? "host-login" : `${profile.provider}-host-login`,
          },
        ] as const,
    ),
  );
  const providers = new Set<string>(Object.values(profiles).map(({ provider }) => provider));
  const configured = [
    { connector: claudeProvider, program: claudeProgram },
    { connector: codexProvider, program: settings.codexProgram },
    { connector: agyProvider, program: settings.agyProgram },
    ...ownProviders,
  ];
  const questions = configured.flatMap(({ connector, program }) => {
    const ask = connector.ask?.bind(connector);
    const chat = connector.chat?.bind(connector);
    return program && ask && providers.has(connector.id) ? [{ id: connector.id, program, ask, chat }] : [];
  });
  // When no profile is available, the last line must also tell the owner what to do.
  let advice: string[] | undefined = [];
  await using opening = new AsyncDisposableStack();
  const options: SessionHostOptions = {
    // Scheduling applies the project limit before a run reaches this host.
    ...session,
    held,
    root,
    hostId,
    profiles,
    onInvalidated(id) {
      reports?.invalidate(id);
    },
    accountKind: "cli_login",
    accountEmails,
    gatewayUrl: settings.toolsUrl,
    factoryTools: toolCatalogue.flatMap(({ name }) =>
      SERVED_TOOLS.includes(name) || (settings.helpers && name === "delegate") ? [name] : [],
    ),
    fragmentedText(provider) {
      return configured.find(({ connector }) => connector.id === provider)?.connector.fragmentedText === true;
    },
    createRuntime(options) {
      const entry = configured.find(({ connector }) => connector.id === options.provider);
      if (!entry?.program) throw new Error("No program configured");
      return entry.connector.open({ ...options, program: entry.program });
    },
    containers: {
      ...containers.value,
      // What a crash left names the image of that time, and only the present one is approved. Its folders are emptied
      // with this one, and a run is checked against it anyway.
      createSandbox: (spec) => containers.value.createSandbox({ ...spec, image }),
    },
    image,
    workspace: workspaceClone({ dataRoot }),
    ...sandbox,
    async repository(id) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id)) throw new Error("Invalid repository");
      const network =
        pinnedNetwork ??
        (await sandboxNetwork(proxy, projectId).catch((error: Error) => {
          report(error.message);
          throw error;
        }));
      return { path: join(dataRoot, "sources", projectId, id), ...network };
    },
    skill: (id, digest) => readSkill(id, digest, ownRoot ? pathToFileURL(join(ownRoot, "skills")) : undefined),
    readLaunch: images.readLaunch,
    async readTurn(execution) {
      // The host compares this with what it was told to run. A file can't tell what was reserved for this attempt.
      const stored = await answers.turn(execution);
      return { execution: stored, content: (await readers.readTurn(stored)).content };
    },
    original: answers.original,
    committedRound: answers.committedRound,
    recordConversation: answers.recordConversation,
    async binding(request) {
      const digest = request.tokenHash.slice("sha256:".length);
      digests.delete(digest);
      digests.add(digest);
      const [oldest] = digests;
      if (oldest && digests.size > 16) digests.delete(oldest);
      return answers.binding(request);
    },
    output: ({ runId }) => ({
      store: { list: async () => ok([]), get: async (name) => err({ kind: "not_found", name }) },
      scanner: scanner.value,
      rotated: () => [Buffer.from(key)],
      async release(kind, bytes) {
        const path = join(root, "outputs");
        await mkdir(path, { recursive: true, mode: 0o700 });
        await writeFile(join(path, `${runId}-${kind}-${randomUUID()}`), bytes, { mode: 0o600 });
      },
      contain: async (reason) => report(`Output of run ${runId} was withheld: ${reason}`),
    }),
    ...observe({ url: live.url, key, projectId }, opening, dependencies.observer ?? startObserver),
    ...tracing?.(key, accountEmails),
    used: answers.used,
    handoffs: answers.handoffs,
    keepQuestion: answers.keepQuestion,
    allowance: answers.allowance,
    split: answers.split,
    pendingSplit: answers.pendingSplit,
    roundScope: answers.roundScope,
    checkRemarks: (execution, reached) => answers.remarks({ execution, ...(reached && { reached }) }),
    async facts(execution) {
      const staged = await answers.staged(execution);
      const waiting = !Array.isArray(staged);
      const stagedRequests = waiting ? [staged.question] : staged;
      // No check of the factory runs on finished work yet, so none can have failed.
      return { stagedRequests, waiting, failureObservations: [] };
    },
    async policy(execution, head) {
      // Nothing records masked paths, contract tests or exploratory branches yet.
      const none = { maskedPaths: [], contractTests: [], amendedTests: [], poc: [] };
      return { ...(await answers.policy(execution)), diffRef: `diff-${head}`, ...none };
    },
    async stage(_journalId, summary, diff) {
      const value: JsonValue = JSON.parse(JSON.stringify(summary));
      await put(Buffer.from(canonicalJson(value)));
      await put(diff);
    },
    keepArtifact: put,
    ...(questions.length > 0 && {
      async ask(question, timeoutMs, signal) {
        const ready = new Set(
          Object.entries(profiles)
            .filter(([id]) => passed.has(id))
            .map(([, profile]) => profile.provider),
        );
        return askWithRetry(
          questions.filter(({ id }) => ready.has(id)),
          question,
          timeoutMs,
          signal,
        );
      },
    }),
    reproduction: {
      async read(digest) {
        // Retry only the read. The test itself must run at most once.
        for (let attempt = 1; ; attempt++) {
          const found = await files.get(projectId, digest);
          if (found.ok) return found.value;
          if (found.error.kind !== "io") return undefined;
          if (attempt === 2) throw new Error("The file store is not available");
          await pause(1_000);
        }
      },
      open: async (repository, itemId) =>
        openTestRunner({
          ...settings,
          machine: sandbox.machine,
          report,
          image: await images.image(itemId),
          projectId,
          hostId,
          repository,
          protectedValues: [
            key,
            ...digests,
            ...accountEmails.map((asciiCaseInsensitive) => ({ asciiCaseInsensitive })),
          ],
        }),
    },
    progress: report,
    logToolInventory: report,
    report(code, next) {
      if (next) advice?.push(next);
      report(`Session host: ${code}${next ? `. ${next}` : ""}`);
    },
  };
  const host = await (dependencies.createHost ?? createSessionHost)(options);
  dependencies.onStop?.(host.stopping);

  // An unavailable program rules out only its own profile.
  const probe = registerActivities(host.activities)["session.probe.v1"];
  await checkPrograms(profiles, passed, advice, report, async (profileId) => {
    const pins = await host.pins(profileId);
    const result =
      host.needsProbe(profileId) &&
      (await probe({
        ...pins,
        requestId: `start-${randomUUID()}`,
        projectId,
        profileId,
        probeGeneration: 1,
        trigger: "probe_started",
      }));
    return { pins, isolated: !result || result.outcome === "isolated" };
  });
  advice = undefined;
  if (held) {
    lifetime?.use(opening.move());
    return host.activities;
  }

  await images.serve(options, scanner.value, key, opening);

  // A failure only leaves copies of the repository on the disk until the next round.
  const tidy = () =>
    removeEndedMirrors(root, (runIds) => answers.ended({ projectId, runIds })).then(
      (unknown) => {
        if (unknown.length > 0) report(`${unknown.length} Git mirrors in ${root} have no whole journal and stay`);
      },
      () => report("The Git mirrors of ended items could not be removed. The runner tries again in an hour"),
    );
  await tidy();
  const tidyWork = () =>
    removeEndedWork(
      join(dataRoot, "projects", projectId, "runs"),
      (runIds) => answers.ended({ projectId, runIds, kept: true }),
      report,
    ).catch(() => report("Kept work of ended items could not be removed. The runner tries again in an hour"));
  const tidyRounds = () =>
    removeEndedRounds(root, (runIds) => answers.ended({ projectId, runIds })).catch(() =>
      report("Saved conversations of ended items could not be removed. The runner tries again in an hour"),
    );
  void tidyWork();
  void tidyRounds();
  const timer = setInterval(() => {
    void tidy();
    void tidyWork();
    void tidyRounds();
    void host.retryUsage();
  }, 3_600_000).unref();
  if (lifetime) {
    const stop = new AbortController();
    void (async () => {
      while (!stop.signal.aborted) {
        await host.observeAgents(report, stop.signal).catch(() => {});
        await pause(5_000, undefined, { signal: stop.signal }).catch(() => {});
      }
    })();
    lifetime.defer(() => stop.abort());
  }
  const observer = opening.move();
  lifetime?.use(observer);
  lifetime?.defer(() => clearInterval(timer));
  return host.activities;
}

/** A failed program check may neither advertise that profile nor disclose program output. */
export async function checkPrograms(
  profiles: Readonly<Record<string, { provider: string; model: string; effort: string }>>,
  passed: Map<string, Digest>,
  advice: readonly string[],
  report: (line: string) => void,
  check: (profileId: string) => Promise<{ pins: Pins; isolated: boolean }>,
) {
  for (const [profileId, profile] of Object.entries(profiles)) {
    try {
      const { pins, isolated } = await check(profileId);
      if (isolated) {
        passed.set(profileId, checkedProfile(profileId, profile, pins));
        continue;
      }
    } catch {
      // The host reports the fixed cause. Never copy program output into the log.
    }
    report(`Profile ${profileId} (${profile.provider}) is unavailable.`);
  }
  if (!passed.size)
    throw new ProgramCheckFailed(
      `No configured profile is available. ${[...new Set(advice)].join(" ")} No agent runs until a profile is available at startup.`,
    );
}
