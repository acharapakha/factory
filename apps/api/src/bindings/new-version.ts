import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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
  | { type: "once_idle" | "now" | "idle" | "resumed" | "began" | "cancel" };

const onceIdle = (state: State) => "choice" in state && state.choice === "once-idle";

export function transition(state: State, event: Event): State {
  if (event.type === "found" && state.state !== "updating") {
    const { available, changes } = event;
    return state.state === "waiting" || state.state === "due"
      ? { ...state, available, changes }
      : { state: "available", available, changes };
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
function load(file: string): State | undefined {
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

function sentence(state: State, { waitingFor, staysOpen }: Tickets) {
  switch (state.state) {
    case "current":
      return "No newer version.";
    case "available":
      return "A newer version is available.";
    case "waiting":
      return `New starts are paused for the update until idle. Tickets still open: ${waitingFor.length}.`;
    case "due": {
      const manual = `Update by hand: stop the factory with Ctrl-C, then run git merge --ff-only ${state.available.slice(0, 12)}, pnpm install --frozen-lockfile and pnpm factory:up.`;
      const recovery =
        "If the new version does not start, go back to the earlier one and take the choice back with: factory new-version cancel.";
      if (state.choice === "now") return `Open tickets go on after the restart. ${manual} ${recovery}`;
      const ended = staysOpen.length
        ? "The remaining tickets stay open and go on after the restart."
        : "Every ticket has ended.";
      return `${ended} ${manual} New starts are paused for the update. Tickets still to finish: 0. ${recovery}`;
    }
    case "updating":
      return "The factory is updating.";
    case "updated":
      return "The factory has been updated.";
    case "failed":
      return state.reason;
  }
}

export async function openVersions(
  env: NodeJS.ProcessEnv,
  owns: (caller: ClientPrincipal) => Promise<boolean>,
  tickets: () => Promise<Tickets>,
  run?: Parameters<typeof checkoutVersions>[1],
) {
  const checkout = env.FACTORY_CHECKOUT && checkoutVersions(env.FACTORY_CHECKOUT, run);
  const running = env.FACTORY_RUNNING_COMMIT ?? "unknown";
  const file = env.FACTORY_DATA_ROOT && join(env.FACTORY_DATA_ROOT, "new-version.json");
  const stored = file ? load(file) : undefined;
  let state: State = checkout && stored ? stored : { state: "current" };
  let warning = "";
  const paused = () => onceIdle(state);
  function save(next: State) {
    if (!file) throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
    try {
      const temporary = `${file}.${randomUUID()}`;
      writeFileSync(temporary, JSON.stringify(next), { mode: 0o600, flag: "wx" });
      renameSync(temporary, file);
    } catch {
      throw new OperationProblem("POLICY_STORE_UNAVAILABLE");
    }
    state = next;
    if (warning === cannotSave) warning = "";
  }
  function apply(event: Event) {
    const next = transition(state, event);
    if (next !== state) save(next);
    if (next.state === "failed") failure = next.reason;
  }
  async function installed(target: string) {
    try {
      return running === target || (!!checkout && (await checkout.includes(target, running)));
    } catch {
      warning = " Could not verify the running version.";
    }
  }
  if (stored) {
    if ("available" in state) {
      const found = await installed(state.available);
      if (found !== undefined) state = transition(state, { type: "startup", installed: found });
    }
    // The repair worker reads the choice from the same file.
    try {
      save(state);
    } catch {
      warning = cannotSave;
    }
  }
  let failure = state.state === "failed" ? state.reason : undefined;
  async function look() {
    if (!checkout) return;
    try {
      if ("available" in state) {
        const found = await installed(state.available);
        if (found === undefined) return;
        apply({ type: "startup", installed: found });
      }
      const target = await checkout.newer(running, "available" in state ? state.available : running);
      if (target) apply({ type: "found", ...target });
      if (warning !== cannotSave) warning = "";
    } catch (error) {
      warning =
        error instanceof OperationProblem
          ? cannotSave
          : " Could not check for a newer version. Check Git and gh access.";
    }
  }
  const owner = async (caller: ClientPrincipal) => caller.verifiedOwnerChannel && (await owns(caller));
  async function read(): Promise<NewVersion> {
    const before = state;
    let open: Tickets = { waitingFor: [], staysOpen: [] };
    let problem: string | undefined;
    if (paused()) {
      try {
        open = await tickets();
      } catch {
        problem = "New starts are paused for the update. Could not read the open tickets. Try again.";
      }
      if (before !== state) return read();
      if (!problem && state.state === "waiting" && !open.waitingFor.length) apply({ type: "idle" });
      if (state.state === "due" && (problem || open.waitingFor.length)) apply({ type: "resumed" });
    }
    const message = checkout
      ? (problem ?? sentence(state, open))
      : "This installation cannot look for newer releases yet.";
    return {
      running,
      state: state.state,
      ...("available" in state && { available: state.available, changes: [...state.changes] }),
      ...("choice" in state && { choice: state.choice }),
      ...open,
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
      if (!checkout) return;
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
