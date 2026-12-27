import { randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { fsArtifactStore } from "@acharapakha/factory-connectors/artifacts-fs";
import { dockerRuntime } from "@acharapakha/factory-connectors/container-docker";
import { claudeRuntime } from "@acharapakha/factory-connectors/runtime-claude";
import { workspaceClone } from "@acharapakha/factory-connectors/workspace-clone";
import { type Digest, type ProjectId, registerActivities, toolCatalogue } from "@acharapakha/factory-contracts";
import { canonicalJson, digestBytes, type JsonValue } from "@acharapakha/factory-contracts/digest";
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { contentReaders } from "@acharapakha/factory-features/messaging/activities/host";
import {
  createSessionHost,
  liveAnswers,
  parseAccountEmails,
  Refusal,
  removeEndedMirrors,
} from "@acharapakha/factory-features/session/activities/host";
import { MIN_VALUE_BYTES, openScanner } from "@acharapakha/factory-platform/scan";
import type { HostSettings } from "./runner.ts";

/** The login of the Claude program on this machine. The project's setup records the same name. */
const ACCOUNT = "host-login";
const SERVED_TOOLS = ["evidence_read", "get_work_context", "pipeline_read", "record_evidence"];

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
export async function runnerStopped(live: HostSettings["live"], projectIds: readonly ProjectId[], why: string) {
  const key = await runnerKey(live.keyFile).catch(() => undefined);
  async function openWork(projectId: ProjectId) {
    if (!key) return undefined;
    for (let left = 3; ; ) {
      try {
        return await liveAnswers({ url: live.url, key, projectId }).open({ projectId });
      } catch {
        left -= 1;
        if (left === 0) return undefined;
        await pause(1_000);
      }
    }
  }
  const open = await Promise.all(projectIds.map(openWork));
  if (open.includes(true)) return new NoAgent(`${why} You can still see and cancel the open ticket`);
  if (open.includes(undefined)) return new NoAgent(`${why} It could not be found out whether a ticket is open`);
  return new Error(why);
}

/**
 * Opens the session host of one project on this machine and checks the installed program before any work is taken.
 * The values that no output may contain are the run's token with its digest, the runner's key and all account
 * addresses. A sandbox gets no secret, so there is no secret store to read.
 */
export async function openSessionHost(
  settings: HostSettings,
  projectId: ProjectId,
  hostId: string,
  report: (line: string) => void,
) {
  const { dataRoot, live, proxy, image, claude } = settings;
  const accounts = parseAccountEmails(
    await privateText(settings.accountFile, "Write the provider addresses into this file"),
    Object.values(settings.profiles).map(({ provider }) => provider),
  );
  if (!accounts.ok) throw new Error(`${settings.accountFile} ${accounts.error}`);
  const key = await runnerKey(live.keyFile);
  if (key.length < MIN_VALUE_BYTES) throw new Error(`${live.keyFile} must hold at least ${MIN_VALUE_BYTES} bytes`);
  const answers = liveAnswers({ url: live.url, key, projectId });
  const root = join(dataRoot, projectId, "host");
  const files = fsArtifactStore({ root: join(dataRoot, "artifacts") });
  const stored = await files.health();
  if (stored.status !== "ok") throw new Error("The file store in FACTORY_DATA_ROOT can't be used");
  const readers = contentReaders(files);
  const scanner = await openScanner({ binaryPath: settings.scanner });
  if (!scanner.ok) throw new Error(`The scanner is not available: ${scanner.error.kind}`);
  const container = proxy && (await readFile(proxy.idFile, "utf8").catch(() => "")).trim();
  if (container === "") throw new Error("The proxy's container is not known. Start the proxy first");
  const containers = dockerRuntime({
    dataRoot,
    socketPath: settings.dockerSocket,
    // A runner that starts again finds the containers of the one before by this name.
    instanceId: `factory-${hostId}`,
    profileDir: fileURLToPath(new URL("../../../../images/sandbox-base", import.meta.url)),
    imagePolicy: {
      mode: "manifest",
      approvedDigests: { "sandbox-base": [image] },
    },
    ...(container && { proxyContainerId: container }),
  });
  if (!containers.ok) throw new Error(`The container settings are not valid: ${containers.error.kind}`);

  async function put(bytes: Uint8Array) {
    const kept = await files.put(projectId, bytes, digestBytes(bytes));
    if (!kept.ok) throw new Error(`The file store refused a file: ${kept.error.kind}`);
  }
  /** The digest of the present run's token. The host names it each time it asks for the token's binding. */
  let tokenDigest: string | undefined;
  type Program = { readonly cliDigest: Digest; readonly cliVersion: string | undefined };
  const same = (a: Program, b: Program) => a.cliDigest === b.cliDigest && a.cliVersion === b.cliVersion;
  /** The program that passed the check at this start. */
  let checked: Program | undefined;
  /** The program updates itself. What the check and the release named must still be what is installed. */
  async function unchanged(approved = checked) {
    if (checked && approved && same(approved, checked) && same(await host.pins(), checked)) return;
    report(
      "The Claude program is not the one that this start or the project's release checked. Start the factory again: it says how to go on",
    );
    throw new Refusal("program_changed");
  }

  /** What the owner can do about a failed check. It ends the start, so it belongs into the last line. */
  const advice: string[] = [];
  const host = await createSessionHost({
    root,
    hostId,
    projectId,
    profileId: settings.profileId,
    profile: { model: claude.model, effort: claude.effort },
    providerAccountRef: ACCOUNT,
    accountKind: "cli_login",
    accountEmails: accounts.value,
    gatewayUrl: settings.toolsUrl,
    factoryTools: toolCatalogue.flatMap(({ name }) => (SERVED_TOOLS.includes(name) ? [name] : [])),
    createRuntime: (options) => claudeRuntime({ ...options, program: claude.program }),
    containers: {
      ...containers.value,
      // What a crash left names the image of that time, and only the present one is approved. Its folders are emptied
      // with this one, and a run is checked against it anyway.
      createSandbox: (spec) => containers.value.createSandbox({ ...spec, image }),
    },
    image,
    workspace: workspaceClone({ dataRoot }),
    // Nobody can open a view yet, so nothing is shown.
    view: { start: async () => ok({ id: randomUUID() }), append: () => ok(undefined), stop: async () => {} },
    ...(proxy && container && { proxy: { containerId: container, settingsFile: proxy.settingsFile } }),
    async repository(id) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id)) throw new Error("Invalid repository");
      return { path: join(dataRoot, "sources", projectId, id), hosts: proxy?.hosts ?? [] };
    },
    skill: async () => {
      throw new Error("No skill is installed on this machine");
    },
    async readLaunch(receipt) {
      const { cliDigest, cliVersion, ...launch } = await readers.readLaunch(receipt);
      await unchanged({ cliDigest, cliVersion });
      return launch;
    },
    async readTurn(execution) {
      // The host compares this with what it was told to run. A file can't tell what was reserved for this attempt.
      const stored = await answers.turn(execution);
      return { execution: stored, content: (await readers.readTurn(stored)).content };
    },
    original: answers.original,
    async binding(request) {
      // The host asks directly before it starts the program.
      await unchanged();
      tokenDigest = request.tokenHash.slice("sha256:".length);
      return answers.binding(request);
    },
    output: ({ runId }) => ({
      store: { list: async () => ok([]), get: async (name) => err({ kind: "not_found", name }) },
      scanner: scanner.value,
      rotated: () => [key, ...(tokenDigest ? [tokenDigest] : [])].map((value) => Buffer.from(value)),
      async release(kind, bytes) {
        const path = join(root, "outputs");
        await mkdir(path, { recursive: true, mode: 0o700 });
        await writeFile(join(path, `${runId}-${kind}-${randomUUID()}`), bytes, { mode: 0o600 });
      },
      contain: async (reason) => report(`Output of run ${runId} was withheld: ${reason}`),
    }),
    used: answers.used,
    async facts(execution) {
      const stagedRequests = await answers.staged(execution);
      // No check of the factory runs on finished work yet, so none can have failed.
      return { stagedRequests, failureObservations: [] };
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
    keepAnswer: put,
    progress: report,
    report(code, next) {
      if (next && !checked) advice.push(next);
      report(`Session host: ${code}${next ? `. ${next}` : ""}`);
    },
  });

  // The pass lives in this process and in the connector, so each start checks again, also with the same program.
  function refused(outcome: string) {
    const why = `The Claude program did not pass the check of its closed settings: ${outcome}. ${advice.join(" ")}`;
    return new ProgramCheckFailed(`${why.trim()} No agent runs until the factory starts again and Claude passes.`);
  }
  const pins = await host.pins().catch(() => {
    throw refused("unusable");
  });
  const result = await registerActivities(host.activities)["session.probe.v1"]({
    ...pins,
    requestId: `start-${randomUUID()}`,
    projectId,
    profileId: settings.profileId,
    probeGeneration: 1,
    trigger: "probe_started",
  });
  if (result.outcome !== "isolated") throw refused(result.outcome);
  checked = pins;

  // A failure only leaves copies of the repository on the disk until the next round.
  const tidy = () =>
    removeEndedMirrors(root, (runIds) => answers.ended({ projectId, runIds })).then(
      (unknown) => {
        if (unknown.length > 0) report(`${unknown.length} Git mirrors in ${root} have no whole journal and stay`);
      },
      () => report("The Git mirrors of ended items could not be removed. The runner tries again in an hour"),
    );
  await tidy();
  setInterval(() => {
    void tidy();
    void host.retryUsage();
  }, 3_600_000).unref();
  return host.activities;
}
