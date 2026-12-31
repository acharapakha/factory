import { closeSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { checkoutVersions, isGitObjectId } from "@acharapakha/factory-connectors/github";
import {
  type ClientPrincipal,
  type NewVersion,
  validateChooseNewVersionInput,
  validateNewVersion,
} from "@acharapakha/factory-contracts";
import { type Binding, OperationProblem } from "./http.ts";

type Target = { available: string; changes: readonly string[] };
type State =
  | { state: "current" | "updated" }
  | { state: "failed"; reason: string }
  | (Target &
      (
        | { state: "available" }
        | { state: "waiting"; choice: "once-idle" }
        | { state: "due" | "updating"; choice: "now" | "once-idle" }
      ));
type Event =
  | ({ type: "found" } & Target)
  | { type: "startup"; installed: boolean }
  | { type: "refused" | "rolled_back"; reason: string }
  | { type: "included" }
  | { type: "once_idle" | "now" | "idle" | "resumed" | "began" | "prepared" | "cancel" };

const onceIdle = (state: State) => "choice" in state && state.choice === "once-idle";

export function transition(state: State, event: Event): State {
  if (event.type === "found" && state.state !== "updating") {
    const { available, changes } = event;
    return state.state === "waiting" || state.state === "due"
      ? { ...state, available, changes }
      : { state: "available", available, changes };
  }
  if (event.type === "rolled_back" && ["updating", "updated", "failed", "available"].includes(state.state))
    return { state: "failed", reason: event.reason };
  if (state.state === "updating") {
    if (event.type === "refused") return { state: "failed", reason: event.reason };
    if (event.type === "included") return { state: "updated" };
    if (event.type === "prepared") return { ...state, state: "due" };
  }
  if ("available" in state) {
    if (event.type === "startup") {
      if (event.installed) return { state: "updated" };
      return state.state === "updating"
        ? { state: "failed", reason: "The new version did not start. The previous one runs." }
        : state;
    }
    if (event.type === "now" && state.state !== "updating") return { ...state, state: "due", choice: "now" };
    if (event.type === "cancel" && (state.state === "waiting" || state.state === "due"))
      return { state: "available", available: state.available, changes: state.changes };
    if (event.type === "once_idle" && state.state !== "updating")
      return onceIdle(state) ? state : { ...state, state: "waiting", choice: "once-idle" };
    if (event.type === "idle" && state.state === "waiting") return { ...state, state: "due" };
    if (event.type === "resumed" && state.state === "due" && onceIdle(state))
      return { ...state, state: "waiting", choice: "once-idle" };
    if (event.type === "began" && state.state === "due") return { ...state, state: "updating" };
  }
  throw new Error(`The factory in state ${state.state} cannot accept ${event.type}.`);
}

type Tickets = Pick<NewVersion, "waitingFor" | "staysOpen">;
const cannotSave = " Could not save the version. Check the data folder.";
export function readVersion(file: string): State | undefined {
  try {
    const stored: unknown = JSON.parse(readFileSync(file, "utf8"));
    if (stored && typeof stored === "object") {
      if ("state" in stored && stored.state === "failed" && "reason" in stored && typeof stored.reason === "string")
        return { state: "failed", reason: stored.reason };
      const value = { ...stored, running: "", sentence: "", waitingFor: [], staysOpen: [] };
      if (validateNewVersion(value)) {
        const { state, choice, available, changes } = value;
        if (state === "current" || state === "updated") return { state };
        if (available && isGitObjectId(available) && changes) {
          if (state === "available") return { state, available, changes };
          if (state === "waiting" && choice === "once-idle") return { state, choice, available, changes };
          if ((state === "due" || state === "updating") && choice) return { state, choice, available, changes };
        }
      }
    }
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
  }
  return { state: "failed", reason: "The stored choice cannot be read. Please choose again." };
}

// The temporary file is also the writer lock. Compare only after taking it so a
// cancelled choice cannot be claimed, and a claim cannot be overwritten.
export function replaceVersion(file: string, before: State, next: State) {
  const temporary = `${file}.writing`;
  const fd = openSync(temporary, "wx", 0o600);
  let replaced = false;
  try {
    if (!isDeepStrictEqual(readVersion(file) ?? { state: "current" }, before)) return false;
    writeFileSync(fd, JSON.stringify(next));
    renameSync(temporary, file);
    replaced = true;
    return true;
  } finally {
    closeSync(fd);
    if (!replaced) unlinkSync(temporary);
  }
}

function sentence(state: State, { waitingFor, staysOpen }: Tickets) {
  switch (state.state) {
    case "current":
      return "No newer version.";
    case "available":
      return "A newer version is available.";
    case "waiting": {
      const keys = waitingFor.slice(0, 10).map(({ ticket }) => ticket);
      if (waitingFor.length > 10) keys.push(`${waitingFor.length - 10} more`);
      const others = staysOpen.length === 1 ? "1 other ticket stays" : `${staysOpen.length} other tickets stay`;
      return (
        "New starts are paused for the update." +
        (keys.length ? ` Waiting for ${keys.join(", ")}. ${others} open without delaying the update.` : "")
      );
    }
    case "due":
    case "updating":
      return (
        "The factory is updating now. Open tickets go on after the restart." +
        (state.choice === "now" ? " Running agents are interrupted twice within a minute or two." : "")
      );
    case "updated":
      return "The factory has been updated.";
    case "failed":
      return state.reason;
  }
}

export async function openVersions(
  env: NodeJS.ProcessEnv,
  owns: (caller: ClientPrincipal) => Promise<boolean>,
  tickets: (begun: boolean) => Promise<Tickets>,
  run?: Parameters<typeof checkoutVersions>[1],
) {
  const checkout = env.FACTORY_CHECKOUT && checkoutVersions(env.FACTORY_CHECKOUT, run);
  const running = env.FACTORY_RUNNING_COMMIT ?? "unknown";
  const file = env.FACTORY_DATA_ROOT && join(env.FACTORY_DATA_ROOT, "new-version.json");
  const stored = file ? readVersion(file) : undefined;
  let state: State = stored ?? { state: "current" };
  let failure = state.state === "failed" ? state.reason : undefined;
  let warning = "";
  function refresh() {
    if (!file || !checkout) return state;
    const latest = readVersion(file) ?? { state: "current" };
    if (!isDeepStrictEqual(latest, state)) {
      state = latest;
      failure = state.state === "failed" ? state.reason : undefined;
      warning = "";
    }
    return state;
  }
  const paused = () => onceIdle(refresh());
  function save(next: State) {
    if (!file) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
    try {
      if (!replaceVersion(file, state, next)) throw new Error("The version choice changed.");
    } catch {
      throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
    }
    state = next;
    if (warning === cannotSave) warning = "";
  }
  function apply(event: Event) {
    const next = transition(state, event);
    if (next !== state || warning === cannotSave) save(next);
    if (next.state === "failed") failure = next.reason;
  }
  async function startup() {
    try {
      if (!checkout) save({ state: "current" });
      else if ("available" in state) {
        const installed = running === state.available || (await checkout.includes(state.available, running));
        apply({ type: "startup", installed });
      } else save(state);
      return true;
    } catch (error) {
      warning = error instanceof OperationProblem ? cannotSave : " Could not verify the running version.";
      return false;
    }
  }
  let retry = stored && !(await startup());
  async function look() {
    refresh();
    if (retry && state === stored) retry = !(await startup());
    if (!checkout || (retry && state === stored) || state.state === "updating") return;
    const before = state;
    try {
      const target = await checkout.newer(running, "available" in state ? state.available : running);
      if (refresh() !== before) return;
      if (target) apply({ type: "found", ...target });
      warning = "";
    } catch (error) {
      warning =
        error instanceof OperationProblem
          ? cannotSave
          : " Could not check for a newer version. Check Git and gh access.";
    }
  }
  const owner = async (caller: ClientPrincipal) => caller.verifiedOwnerChannel && (await owns(caller));
  async function read(): Promise<NewVersion> {
    const before = refresh();
    let open: Tickets = { waitingFor: [], staysOpen: [] };
    let problem: string | undefined;
    if (onceIdle(before) && before.state !== "updating") {
      try {
        open = await tickets(before.state === "due");
      } catch {
        problem = "New starts are paused for the update. Could not read the open tickets. Try again.";
      }
      if (before !== refresh()) return read();
      if (warning !== cannotSave) {
        if (!problem && state.state === "waiting" && !open.waitingFor.length) apply({ type: "idle" });
        if (state.state === "due" && (problem || open.waitingFor.length)) apply({ type: "resumed" });
      }
    }
    const message = checkout
      ? (problem ?? sentence(state, open))
      : "This installation cannot look for newer releases yet.";
    // Clients refuse an answer with rows of several projects. The sentence names the tickets of all of them.
    const projectId = (open.waitingFor[0] ?? open.staysOpen[0])?.projectId;
    return {
      running,
      state: state.state,
      ...("available" in state && { available: state.available, changes: [...state.changes] }),
      ...("choice" in state && { choice: state.choice }),
      waitingFor: open.waitingFor.filter((row) => row.projectId === projectId),
      staysOpen: open.staysOpen.filter((row) => row.projectId === projectId),
      sentence: (failure && state.state === "available" ? `${failure} ` : "") + message + warning,
    };
  }
  const bindings: Binding[] = [
    ["GetNewVersion", async (caller) => ((await owner(caller)) ? read() : undefined)],
    [
      "ChooseNewVersion",
      async (caller, input, _params, _proof, check, _clean, login) => {
        if (!(await owner(caller))) return;
        if (!validateChooseNewVersionInput(input)) throw new OperationProblem("invalid_request");
        await check?.();
        await login?.();
        try {
          refresh();
          apply({ type: input.choice === "once-idle" ? "once_idle" : input.choice });
          failure = undefined;
        } catch (error) {
          throw error instanceof OperationProblem ? error : new OperationProblem("invalid_request");
        }
        return { requestId: input.requestId, answer: await read() };
      },
    ],
  ];
  let timer: NodeJS.Timeout | undefined;
  let checking: Promise<void> | undefined;
  let tick = 0;
  function poll() {
    if (checking) return;
    checking = (async () => {
      if (tick++ % 5 === 0) await look();
      if (paused()) await read();
    })()
      .catch(() => console.error("Could not save the factory version choice."))
      .finally(() => {
        checking = undefined;
      });
  }
  return {
    look,
    bindings,
    paused,
    start() {
      if (!checkout && warning !== cannotSave) return;
      poll();
      timer = setInterval(poll, 60_000);
      timer.unref();
    },
    stop() {
      clearInterval(timer);
      return checking;
    },
  };
}
