import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { checkMachine } from "@acharapakha/factory-connectors/machine-seatbelt";
import { validateItemId } from "@acharapakha/factory-contracts";
import {
  type HostQuestions,
  type ItemQuestion,
  Refusal,
  type SessionHostOptions,
  type TicketPlace,
} from "@acharapakha/factory-features/session/activities/host";
import { type MachineHost, machineHost } from "./machine.ts";
import type { HostSettings } from "./runner.ts";

/** What a run needs of its place. Without `machine` its commands run in a container. */
export type Place = Pick<SessionHostOptions, "proxy"> & { readonly machine?: MachineHost };
type Settings = Pick<HostSettings, "dataRoot" | "proxy" | "factoryHome" | "environment">;

/**
 * Where the agents of a project work. The project file gives the place at the start. The owner's confirmed choice,
 * which the API knows, counts for each ticket that began after it, without a restart.
 */
export async function openPlaces(
  settings: Settings,
  projectId: ItemQuestion["projectId"],
  ask: NonNullable<HostQuestions["place"]>,
  report: (line: string) => void,
  check: typeof checkMachine = checkMachine,
  platform: NodeJS.Platform = process.platform,
) {
  const { proxy, dataRoot, factoryHome, environment } = settings;
  const machines = new Map<string, MachineHost>();
  function machineFor(readable: readonly string[] | undefined) {
    if (!proxy || !factoryHome) throw new Error("The factory's folder is unknown. Set FACTORY_HOME.");
    const key = JSON.stringify(readable ?? []);
    const known = machines.get(key);
    if (known) return known;
    const made = machineHost({
      path: process.env.PATH ?? "",
      home: homedir(),
      ...(readable && { readable }),
      private: [factoryHome, dataRoot, dirname(proxy.settingsFile)],
    });
    machines.set(key, made);
    return made;
  }
  let usable = false;
  async function onMachine(readable: readonly string[] | undefined): Promise<Place & { machine: MachineHost }> {
    if (!usable) {
      const reason = await check();
      if (reason) throw new Error(reason);
      usable = true;
    }
    const text = proxy?.portFile && (await readFile(proxy.portFile, "utf8").catch(() => "")).trim();
    if (!proxy || !text || !/^[1-9]\d{0,4}$/.test(text) || Number(text) > 65535)
      throw new Error("The local proxy port is unknown. Start the proxy first.");
    return { proxy: { port: Number(text), settingsFile: proxy.settingsFile }, machine: machineFor(readable) };
  }

  const fileSaysMachine = environment?.run === "machine";
  const container = proxy && (await readFile(proxy.idFile, "utf8").catch(() => "")).trim();
  if (proxy && !container && !fileSaysMachine)
    throw new Error("The proxy's container is not known. Start the proxy first");
  const sandbox: Place =
    proxy && container ? { proxy: { containerId: container, settingsFile: proxy.settingsFile } } : {};
  // Without the folders that the file names: one that is gone counts only for a ticket that works here.
  const own = fileSaysMachine ? await onMachine(undefined) : sandbox;
  if (fileSaysMachine) {
    const named = environment.readable?.join(", ");
    report(`Project ${projectId} runs the commands of its agents on this computer, without a container.`);
    report(
      `They can read the ticket's checkout, the system and developer tools, Homebrew without its etc and var, and ${named ?? "nothing else you named"}.`,
    );
    report("They have none of your logins, so a tool or a private registry that needs one fails.");
    report(
      "An agent that writes code can't call a server it starts itself. A test that reproduces a bug can reach every program here that listens on a port from 49152 up.",
    );
    try {
      machineFor(environment.readable);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      report(`No ticket can work directly on this computer as the project file says. ${error.message}`);
    }
  }
  /** It ends what an earlier run left here, which needs none of the folders that the run could read. */
  function forCleanup(): Place | undefined {
    if (own.machine) return own;
    if (platform !== "darwin" || !proxy || !factoryHome) return undefined;
    try {
      // With the proxy's settings, where the run's access to the internet has to end too.
      return { ...sandbox, machine: machineFor(undefined) };
    } catch {
      // A run that was left here is then reported as not cleaned up.
      return undefined;
    }
  }
  const cleanup = forCleanup();
  const refusing = (itemId: string) => (error: Error) => {
    report(`Item ${itemId} can't work directly on this computer. ${error.message}`);
    throw new Refusal("machine_unavailable");
  };

  return {
    container,
    own,
    sandbox,
    cleanup,
    /** Where this ticket works. `chosen` is the owner's choice. Without one the project file says it. */
    async of(itemId: string | undefined): Promise<{ place: Place; chosen?: TicketPlace }> {
      if (!validateItemId(itemId)) throw new Error("The launch names no item");
      const chosen = await ask({ projectId, itemId });
      if (!chosen)
        return { place: fileSaysMachine ? await onMachine(environment.readable).catch(refusing(itemId)) : sandbox };
      if (chosen.place === "sandbox") return { place: sandbox, chosen };
      return { place: await onMachine(chosen.readable).catch(refusing(itemId)), chosen };
    },
  };
}

export type Places = Awaited<ReturnType<typeof openPlaces>>;
