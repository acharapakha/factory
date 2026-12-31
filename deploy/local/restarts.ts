// Starts the programs of a project again when they ended without having been told to.
import type { Down } from "../../apps/api/src/bindings/readiness.ts";
import type { LocalProject } from "./factory.ts";
import type { launch } from "./launch.ts";
import type { Projects } from "./supervisor.ts";

/** The pauses before each new start. When the programs end once more after the last one, the factory stops trying. */
const PAUSES_MS = [5_000, 30_000, 120_000];
/** Programs that ran this long count as working, so their next end is the first one again. */
const STEADY_MS = 10 * 60_000;
/** Enough for one line of a program. What the API reads about all projects has to stay small. */
const MAX_REASON = 300;

type Fall = {
  /** What the owner reads on the project. The API scans the output for secrets and can show the notice without it. */
  readonly text: Down;
  /** When the programs start again. Without it the factory has stopped trying. */
  readonly at?: number;
};

/** Which projects are down because a program ended, and when each of them starts again. */
export function falls(now: () => number, say: (line: string) => void) {
  const down = new Map<string, Fall>();
  /** Ends in a row, and since when the programs run again. */
  const history = new Map<string, { count: number; since?: number }>();
  return {
    get: (id: string) => down.get(id),
    /** Undefined if every project runs. */
    texts: () => (down.size ? Object.fromEntries([...down].map(([id, { text }]) => [id, text])) : undefined),
    isDue: (id: string) => (down.get(id)?.at ?? Infinity) <= now(),
    fell(id: string, reason: string) {
      const { count = 0, since } = history.get(id) ?? {};
      const before = since !== undefined && now() - since >= STEADY_MS ? 0 : count;
      history.set(id, { count: before + 1 });
      const why = [...reason.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")].slice(0, MAX_REASON).join("");
      // The supervisor puts which program ended and how before the colon, and what the program said after it.
      const [how = "", ...said] = why.split(": ");
      const output = said.join(": ");
      const text = (notice: string): Down => ({ notice: `${notice}: ${how}`, ...(output && { output }) });
      const pause = PAUSES_MS[before];
      if (pause === undefined) {
        const notice =
          "They ended again and again, so the factory stopped trying. Put this right and start the factory again";
        down.set(id, { text: text(notice) });
        say(`The programs of project ${id} don't run. ${notice}: ${why}`);
        return;
      }
      down.set(id, {
        text: text("The factory starts them again by itself. The reason for their end"),
        at: now() + pause,
      });
      say(`The programs of project ${id} are started again in ${pause / 1000} s`);
    },
    /** They run again. Only time tells whether they keep running. */
    rose(id: string) {
      down.delete(id);
      const { count } = history.get(id) ?? {};
      if (count !== undefined) history.set(id, { count, since: now() });
    },
    /** Somebody ended them on purpose, or starts them in another way. */
    forget(id: string) {
      down.delete(id);
      history.delete(id);
    },
  };
}

/** Starts each project again whose time has come, without waiting for the others. */
export function restarts({
  added,
  programs,
  unchanged,
  awaitsCommand,
  signal,
  say,
}: {
  added: ReturnType<typeof launch>["added"];
  programs: Projects;
  unchanged: () => Promise<boolean>;
  /** The owner's stop can be stored before this launcher knows of it. It goes first. */
  awaitsCommand: (id: string) => boolean;
  signal: AbortSignal;
  say: (line: string) => void;
}) {
  const underWay = new Map<string, Promise<void>>();
  let unsaved = false;
  const save = () => {
    try {
      added.publish();
      unsaved = false;
    } catch (error) {
      if (!unsaved) say(`Cannot publish readiness: ${error instanceof Error ? error.message : String(error)}`);
      unsaved = true;
    }
  };

  async function start(project: LocalProject): Promise<void> {
    const { projectId } = project;
    const fall = added.fall(projectId);
    // The owner's stop or change, or another end, can come at any moment. Then this start has no say any more.
    const over = () => signal.aborted || added.fall(projectId) !== fall;
    let reason: string;
    try {
      // The programs come from the checkout, and those of another build must not take up the open tickets.
      const same = await unchanged();
      if (over()) return;
      if (!same) reason = "The factory's code or settings changed since its start, or they could not be read.";
      else {
        const result = await programs.start(projectId, added.pair(project, added.placesOf(projectId)));
        if (over() || result.is === "stopped") return;
        if (result.is === "failed") reason = result.reason;
        else if (result.is === "refused") reason = "Another start was under way.";
        // As after a start of the factory: open tickets go on, and new ones wait until the API confirms the checks.
        else if (added.readmit(project, { ready: result.lines })) {
          say(`The programs of project ${projectId} run again.`);
          return save();
        } else {
          await programs.end(projectId);
          reason = "The runner did not say that it serves this project.";
        }
      }
    } catch (error) {
      reason = `They could not be started: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (over()) return;
    added.fell(projectId, reason);
    save();
  }

  return {
    look() {
      if (signal.aborted) return;
      if (unsaved) save();
      for (const project of added.due()) {
        const { projectId } = project;
        if (underWay.has(projectId) || awaitsCommand(projectId)) continue;
        underWay.set(
          projectId,
          start(project).finally(() => underWay.delete(projectId)),
        );
      }
    },
    /** Once the factory stops, nothing new begins. */
    settled: () => Promise.all(underWay.values()),
  };
}
