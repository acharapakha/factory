// How a change of a running project's settings goes through the queue of project requests.
import {
  type ChangeRequest,
  isProjectRequestProblem,
  type ProjectRequestProblem,
  type ProjectRequestState,
} from "../../apps/api/src/bindings/project-requests.ts";
import type { Digest } from "../../packages/contracts/src/digest.ts";
import type { ProjectId } from "../../packages/contracts/src/index.ts";

export type Change = { request: ChangeRequest; projectId: ProjectId; draft: string; earlier: string };
export type PreparedChange = Change & { draftDigest: Digest; earlierDigest: Digest };

export type ChangeEffects = {
  /**
   * Closes the project for new tickets, then writes the next version of its file and an exact copy of the present one.
   * Its programs go on. "same" means that the file has all of it already.
   */
  prepare(
    work: Change,
    signal: AbortSignal,
    waiting?: PreparedChange,
  ): Promise<{ draftDigest: Digest; earlierDigest: Digest } | ProjectRequestProblem | "same" | "waiting" | "stopped">;
  /** Takes tickets again, if the programs still run. */
  release(work: Change): boolean;
  /** Ends the programs and sets the project up with the next version. What it leaves is told by the database. */
  setup(work: PreparedChange, signal: AbortSignal): Promise<"active" | "stopped" | ProjectRequestProblem>;
  /** Puts the next version in the place of the file, unless somebody edited it. From here on it counts. */
  place(work: PreparedChange, signal: AbortSignal): Promise<"placed" | ProjectRequestProblem>;
  /** Which version is in place. Anything else than the two is what somebody wrote by hand. */
  file(work: PreparedChange): "changed" | "earlier" | "edited";
  /** Sets the project up with the copy of its earlier file. Rejects while that doesn't work. */
  restore(work: PreparedChange, signal: AbortSignal): Promise<undefined | "stopped">;
  /** Runs the project by the file that is in place. */
  start(work: PreparedChange, mode: "fresh" | "recover", signal: AbortSignal): Promise<"ready" | "down" | "stopped">;
  /** Says what counts after a crash on the way back, unless the project runs. */
  leave(work: PreparedChange): void;
  /** Tells the API what runs. Always before a request is over, so that nobody finds the one without the other. */
  publish(): void;
};

const failed: ProjectRequestProblem = { code: "setup_failed", step: "checking" };

/**
 *     checking   --refused, nothing touched--> refused
 *     checking   --both versions written--> setting_up --active--> file replaced --> starting --> ready | down
 *     setting_up --failed, or the file was edited--> setting_up, restoring --earlier settings active--> refused
 *
 * Until the file is replaced, every full start puts the earlier settings in force by itself. A request that it finds
 * before that point begins again. One that was restoring is over, and so is one whose file was edited meanwhile.
 */
export async function advanceChange(
  work: Change,
  state: ProjectRequestState,
  {
    effects,
    save,
    time,
    touched,
    retry,
    signal,
  }: {
    effects: ChangeEffects;
    save: (next: ProjectRequestState) => void;
    time: () => string;
    /** Whether this launcher began the setup of this change. */
    touched: { has(): boolean; add(): void };
    /** Look again later. Other requests go on meanwhile. */
    retry: (stopped: boolean) => void;
    signal: AbortSignal;
  },
) {
  const { projectId } = work;
  const finish = (next: "ready" | "down" | "refused", problem?: ProjectRequestProblem) =>
    save({ projectId, state: next, since: time(), ...(problem && { problem }) });
  const digests = ({ draftDigest, earlierDigest }: ProjectRequestState): PreparedChange => {
    if (!draftDigest || !earlierDigest) throw new Error("Project change has no digests.");
    return { ...work, draftDigest, earlierDigest };
  };
  const start = async (prepared: PreparedChange, mode: "fresh" | "recover") => {
    const result = await effects.start(prepared, mode, signal).catch(() => "down" as const);
    if (signal.aborted) return;
    if (result === "stopped") return retry(true);
    effects.publish();
    return result;
  };
  const restore = async (prepared: PreparedChange, problem: ProjectRequestProblem) => {
    const { draftDigest, earlierDigest } = prepared;
    save({ projectId, state: "setting_up", since: time(), draftDigest, earlierDigest, restoring: true, problem });
    let result: "stopped" | undefined;
    try {
      result = await effects.restore(prepared, signal);
    } catch (error) {
      if (!signal.aborted) retry(false);
      throw error;
    }
    if (signal.aborted) return;
    if (result) return retry(true);
    // Whether the programs run again is the launcher's word on the project. The answer to the request is this one.
    if (await start(prepared, "fresh")) finish("refused", problem);
  };

  if (state.state === "setting_up") {
    const prepared = digests(state);
    if (!touched.has() && state.restoring) {
      effects.leave(prepared);
      return finish("refused", state.problem ?? failed);
    }
    const file = effects.file(prepared);
    if (file === "changed") state = { ...state, state: "starting" };
    else if (!touched.has() && file === "edited")
      return finish("refused", { code: "project_files_invalid", step: "checking" });
    else if (touched.has()) return restore(prepared, state.problem ?? failed);
  }
  let current = state.state === "starting" ? digests(state) : undefined;
  // This start has set up the file that is there. Without the change in it, the change isn't what runs.
  if (current && !touched.has() && effects.file(current) !== "changed")
    return finish("refused", { code: "project_files_invalid", step: "checking" });
  if (!current) {
    const waiting = state.modelWaiting ? digests(state) : undefined;
    const written = await effects.prepare(work, signal, waiting).catch((error: unknown) => {
      effects.release(work);
      throw error;
    });
    if (signal.aborted) return;
    if (written === "stopped") return retry(true);
    if (written === "waiting") return retry(false);
    if (
      work.request.change.modelSelection !== undefined &&
      !waiting &&
      typeof written === "object" &&
      "draftDigest" in written
    ) {
      save({ projectId, state: "checking", since: time(), modelWaiting: true, ...written });
      return;
    }
    if (written === "same" || !("draftDigest" in written)) {
      const runs = effects.release(work);
      return written === "same" ? finish(runs ? "ready" : "down") : finish("refused", written);
    }
    const prepared = { ...work, ...written };
    save({ projectId, state: "setting_up", since: time(), ...written });
    touched.add();
    const result = await effects.setup(prepared, signal);
    if (signal.aborted) return;
    if (result === "stopped") return retry(true);
    if (result !== "active") return restore(prepared, result);
    const placed = await effects.place(prepared, signal);
    if (signal.aborted) return;
    if (placed !== "placed") return restore(prepared, placed);
    save({ projectId, state: "starting", since: time(), ...written });
    current = prepared;
  }
  const result = await start(current, touched.has() ? "fresh" : "recover");
  if (result) save({ projectId, state: result, since: time(), draftDigest: current.draftDigest });
}

/** For a step that ended without a reason that a client knows. */
export const setupProblem = (step: string | undefined): ProjectRequestProblem => {
  if (step === undefined) return failed;
  const problem = { code: "setup_failed", step };
  return isProjectRequestProblem(problem) ? problem : failed;
};
