// The watch over a published pull request that waits for people outside the factory. It looks, decides with pr-watch.ts
// and waits. It gives its place back for the wait, so nobody's ticket stands behind a review that takes weeks. A refused
// return is tried again after the next look.

import type { Id, PrObservation } from "@acharapakha/factory-contracts";
import type { ItemId, ProjectId } from "@acharapakha/factory-contracts/kernel";
import { type NextStep, nextStep, type STOP_REASONS } from "./pr-watch.ts";

export const PR_WATCH = {
  pollMs: 5 * 60_000,
  /** Thirty days, less a few minutes for each time a place comes back. A pause makes no look, so it uses none up. */
  maxLooks: 30 * 24 * 12,
} as const;

/**
 * All that a watch keeps. The caller is to carry it into the next run of the workflow, where newer code may read it, so a
 * new field must be optional.
 */
export interface PrWatch {
  readonly projectId: ProjectId;
  readonly itemId: ItemId;
  readonly traversalId: Id;
  readonly stageId: Id;
  /** The publication that opened or updated the pull request with the commit that is watched. */
  readonly operationKey: Id;
  looks: number;
  /** People outside are needed. Until then the stage goes on as if there were no watch. */
  waits?: true;
  /** The ticket gave its place back, and needs one again before it sends anything. */
  away?: true;
  /** What the last look waited for. */
  reason?: WatchReason;
}

/** `place`: the pull request needs work or a merge, and no place is free for it. */
export type WatchReason = Extract<NextStep, { step: "wait" }>["for"] | "host_unreadable" | "access_withdrawn" | "place";
export type WatchStop = (typeof STOP_REASONS)[number] | "pr_target_changed" | "pr_watch_exhausted";
export type WatchEnd =
  | { readonly step: "merge" | "join" }
  | { readonly step: "accept" | "return"; readonly observationId: Id }
  | { readonly step: "stop"; readonly reason: WatchStop };

type Observed = Extract<PrObservation, { variant: "observed" }>;

/** What a watch needs of the workflow. Every wait ends with an error when the item is over or its runtime is revoked. */
export interface WatchHost {
  /** Null if the call was never answered. */
  look(): Promise<PrObservation | null>;
  /**
   * False if the ticket has to keep its place for now. Asked again it changes nothing, except that it takes back a
   * request for a place, because others can't start past one.
   */
  leave(): Promise<boolean>;
  /** False as long as no place is free. The request then stays in line until `leave`, or until the stage ends. */
  comeBack(): Promise<boolean>;
  /** Shows what the ticket waits for. */
  show(reason: WatchReason): Promise<void>;
  /** Passes once the item runs, so a stopped one neither looks nor sends. */
  running(): Promise<void>;
  /** A quiet moment, with nothing sent and nothing unanswered. The workflow may continue as a new run here. */
  rest(ms: number): Promise<void>;
}

function decide(looked: Observed): NextStep | { readonly step: "stop"; readonly reason: WatchStop } {
  const { headRevision: head, publishedRevision, status } = looked;
  // The approval was for one branch. Anybody who may write can point the pull request at another.
  if (looked.targetBranch !== looked.baseBranch) return { step: "stop", reason: "pr_target_changed" };
  if (status.variant !== "open") {
    const state = status.variant === "merged" ? ({ variant: "merged", commit: head } as const) : status;
    return nextStep(
      { state, head, mergeable: "unknown", checks: "unknown", review: "unknown" },
      publishedRevision,
      "external",
    );
  }
  const { mergeability, checks, review, baseRevision, requiresUpToDate, route } = status;
  const known = baseRevision !== null && requiresUpToDate !== "unknown" && route !== "unknown";
  return nextStep(
    {
      state: { variant: "open" },
      head,
      mergeable:
        mergeability === "conflict" || mergeability === "behind"
          ? mergeability
          : mergeability === "mergeable" && known
            ? "yes"
            : "unknown",
      // Without any check nothing says yet that the change is good.
      checks: checks === "none" ? "running" : checks,
      review,
    },
    publishedRevision,
    // An unknown way already makes the pull request unknown above, and nobody outside is known to merge.
    route === "unknown" ? "direct" : route,
  );
}

/** Unknown facts don't show that anybody is needed: a host can hide its rules, and its own refusal still counts. */
const needsPeople = ({ status }: Observed) =>
  status.variant === "open" &&
  (status.review === "missing" || status.review === "changes_requested" || status.route === "external");

/** Watches until the pull request is merged or needs work. It sends nothing itself. */
export async function watchPr(watch: PrWatch, host: WatchHost): Promise<WatchEnd> {
  while (watch.looks < PR_WATCH.maxLooks) {
    await host.running();
    watch.looks += 1;
    const looked = (await host.look()) ?? ({ variant: "unavailable", reason: "host_unreadable" } as const);
    let reason: WatchReason;
    if (looked.variant === "unavailable") ({ reason } = looked);
    else {
      const next = decide(looked);
      const { observationId } = looked;
      if (needsPeople(looked)) watch.waits = true;
      // Neither needs a place: nothing is sent any more.
      if (next.step === "stop") return next;
      if (next.step === "accept") return { step: "accept", observationId };
      // Where nobody outside is needed, the stage's own way to the merge waits for checks and joins a moved branch.
      const step = watch.waits ? next.step : "merge";
      if (step === "wait") reason = next.step === "wait" ? next.for : "host";
      else {
        if (!watch.away) return step === "return" ? { step, observationId } : { step };
        if (watch.looks >= PR_WATCH.maxLooks) break;
        if (await host.comeBack()) {
          delete watch.away;
          // The answer can have taken long, so only a new look with the place in hand leads on.
          continue;
        }
        reason = "place";
      }
    }
    if (watch.reason !== reason) {
      watch.reason = reason;
      await host.show(reason);
    }
    if (watch.looks >= PR_WATCH.maxLooks) break;
    if (reason !== "place" && (await host.leave())) watch.away = true;
    await host.rest(PR_WATCH.pollMs);
  }
  return { step: "stop", reason: "pr_watch_exhausted" };
}
