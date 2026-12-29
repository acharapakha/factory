// Run from the checkout. The stop path needs neither a login nor a working database.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { checkRegister, detection, question, type Register } from "../../apps/api/src/bindings/incident-case.ts";
import { secretRemediationTransition } from "../../packages/domain/ledger/src/machines.ts";
import {
  databaseEnv,
  fileProblem,
  folderProblem,
  InvalidFactoryHome,
  localProjects,
  onlyStart,
  type Places,
  places,
  Refused,
} from "./factory.ts";
import { cancelResume, incidentStack, lockRegister, type MaintenanceSystem, registerPath } from "./maintenance.ts";

function load(at: Places): Register {
  const path = registerPath(at);
  if (dirname(path) === at.home && !lstatSync(path, { throwIfNoEntry: false }))
    return { installation: randomUUID(), generation: 0, incident: "clear" };
  if (fileProblem(path)) throw new Error();
  const record: Register = JSON.parse(readFileSync(path, "utf8"));
  checkRegister(record);
  return record;
}

function save(at: Places, record: Register) {
  checkRegister(record);
  const path = registerPath(at);
  const next = join(dirname(path), `.${randomUUID()}.new`);
  writeFileSync(next, JSON.stringify(record), { mode: 0o600, flag: "wx", flush: true });
  renameSync(next, path);
  const folder = openSync(dirname(path), "r");
  try {
    fsyncSync(folder);
  } finally {
    closeSync(folder);
  }
}

export function quarantine(at: Places, args: string[], say = console.log) {
  const found = detection(args, randomUUID());
  using _lock = lockRegister(at);
  const record = load(at);
  const cases = record.cases ?? [];
  const previous = cases.find((c) => c.detectionId === found.detectionId);
  if (previous) {
    if (previous.projectId !== found.projectId) throw new Error();
    // A repeat invalidates an outstanding question. Keep earlier references.
    found.entryIds = [...new Set([...previous.entryIds, ...found.entryIds])];
    if (previous.rotationEvidenceDigest) {
      found.rotationEvidenceDigest = previous.rotationEvidenceDigest;
      found.tag = previous.tag;
    }
  }
  save(at, { ...record, incident: "open", cases: [...cases.filter((c) => c !== previous), found] });
  say("Incident recorded. Starts are blocked.");
  cancelResume(at);
}

async function waitForStop(at: Places, system: MaintenanceSystem) {
  const now = system.now ?? Date.now;
  const until = now() + 360_000;
  for (;;) {
    try {
      return onlyStart(at);
    } catch (error) {
      if (!(error instanceof Refused) || now() >= until) throw error;
      await (system.sleep ?? pause)(250);
    }
  }
}

export function incidentApproval(
  states: ReadonlyMap<string, { lifecycle: string }>,
  projects: readonly { projectId: string; approvalCode: boolean }[],
  detected: string,
) {
  const current = (id: string) => states.get(id)?.lifecycle !== "archived";
  for (const id of [...states.keys(), detected])
    if (current(id) && !projects.some((p) => p.projectId === id)) throw new Error();
  return projects.some((p) => current(p.projectId) && p.approvalCode);
}
async function run(at: Places, args: string[], input: NodeJS.ProcessEnv, system: MaintenanceSystem) {
  if (folderProblem(at.home)) throw new Error();
  const { FACTORY_TOKEN, ...settings } = input;
  if (args[0] === "stop") {
    quarantine(at, args.slice(1), system.output?.log);
    using _lock = await waitForStop(at, system);
    await incidentStack(at, settings, undefined, system);
    (system.output ?? console).log("The local factory is stopped.");
    return;
  }
  using _lock = onlyStart(at);
  const { scope, current: detection } = question(load(at), args);
  if (!FACTORY_TOKEN) throw new Error();
  const projects = await localProjects(at, settings);
  await incidentStack(
    at,
    settings,
    (stack, states) => {
      const code = incidentApproval(states, projects, detection.projectId);
      const env = {
        ...databaseEnv(at, stack),
        FACTORY_LOGIN_ROOT: at.logins,
        FACTORY_TOKEN,
        FACTORY_APPROVAL_CODE: String(code),
        FACTORY_INCIDENT_REGISTER: registerPath(at),
        FACTORY_INCIDENT_SCOPE: scope,
      };
      const command = ["apps/api/src/main.ts", "incident", ...args];
      return system.incidentChild?.(command, env) ?? spawn(process.execPath, command, { stdio: "inherit", env });
    },
    system,
  );
  confirmIncident(at, args, scope, system.output?.log);
}

export function confirmIncident(at: Places, args: string[], scope: string, say = console.log) {
  // A new detection during the prompt takes precedence, even for the same entry.
  using _register = lockRegister(at);
  const record = load(at);
  const confirmed = question(record, args);
  if (confirmed.scope !== scope) throw new Error();
  if (confirmed.removal) {
    say("Target confirmed. No entries were changed. Starts remain blocked.");
    return;
  }
  const { current, rotation } = confirmed;
  const before = { tag: current.tag };
  if (rotation) {
    const contained = secretRemediationTransition(before, { type: "contain" });
    if (!contained.ok) throw new Error();
    const verified = secretRemediationTransition(contained.value.state, { type: "rotation_verified" });
    if (!verified.ok || verified.value.state.tag !== "rotated_verified") throw new Error();
    current.tag = verified.value.state.tag;
    current.rotationEvidenceDigest = rotation;
  } else {
    const cleared = secretRemediationTransition(before, { type: "owner_clear_t2" });
    if (!cleared.ok || cleared.value.state.tag !== "cleared_false_positive") throw new Error();
    current.tag = cleared.value.state.tag;
    current.clearedAt = new Date().toISOString();
  }
  record.incident = record.cases?.every((c) => c.clearedAt) ? "clear" : "open";
  cancelResume(at);
  save(at, record);
  say(record.incident === "clear" ? "False positive cleared. Start manually." : "Recorded. Starts remain blocked.");
}

export async function incidentCommand(args: string[], env: NodeJS.ProcessEnv, system: MaintenanceSystem = {}) {
  const output = system.output ?? console;
  try {
    await run(places(undefined, env), args, env, system);
    return 0;
  } catch (error) {
    if (error instanceof InvalidFactoryHome) output.error(error.message);
    else output.error("Incident command incomplete. Check the register and confirm shutdown before proceeding.");
    return 1;
  }
}

if (import.meta.main) process.exitCode = await incidentCommand(process.argv.slice(2), process.env);
