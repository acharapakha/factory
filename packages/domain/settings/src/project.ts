import type { ProjectId, Transition } from "@acharapakha/factory-contracts/kernel";
import { type Builders, type InvalidTransition, machine, type Step } from "./machine.ts";
import {
  type ProjectLifecycleGuard,
  type ProjectLifecycleTransitionId,
  projectLifecycleStep,
} from "./machines/project_lifecycle.generated.ts";

export const SETUP_STEPS = [
  "temporal_route",
  "nats_account",
  "storage_root",
  "knowledge_index",
  "repository_copy",
  "ticket_tracker",
  "settings",
  "runtime_release",
  "capacity",
  "access",
] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
type OutstandingWork = "provisioning" | "run" | "effect" | "dispatch" | "human_obligation";

export type ProjectState =
  | { readonly projectId: ProjectId; readonly tag: "provisioning" }
  | { readonly projectId: ProjectId; readonly tag: "provisioning_failed"; readonly step: SetupStep }
  | { readonly projectId: ProjectId; readonly tag: "active" }
  | { readonly projectId: ProjectId; readonly tag: "suspended" }
  | { readonly projectId: ProjectId; readonly tag: "archived" };

export type ProjectEvent =
  | { readonly type: "all_scopes_self_checked" }
  | { readonly type: "self_check_failed"; readonly step: SetupStep }
  | { readonly type: "provision_retried" }
  | { readonly type: "owner_suspend" }
  | { readonly type: "owner_resume" }
  | {
      readonly type: "owner_archive_t3";
      readonly proofFresh: boolean;
      readonly versionMatches: boolean;
      readonly outstanding: readonly OutstandingWork[];
    };

export type ProjectEffect = {
  readonly type: "retire_pending_enrollments" | "disable_selected_generations" | "consume_proof";
  readonly projectId: ProjectId;
};

const guards: Record<ProjectLifecycleGuard, (state: ProjectState, event: ProjectEvent) => boolean> = {
  archive_ready: (_, event) =>
    event.type === "owner_archive_t3" &&
    event.proofFresh === true &&
    event.versionMatches === true &&
    Array.isArray(event.outstanding) &&
    event.outstanding.length === 0,
};

function archive({ projectId }: ProjectState): Step<Extract<ProjectState, { tag: "archived" }>, ProjectEffect> {
  return {
    state: { tag: "archived", projectId },
    effects: [
      { type: "retire_pending_enrollments", projectId },
      { type: "disable_selected_generations", projectId },
      { type: "consume_proof", projectId },
    ],
  };
}

const build: Builders<ProjectState, ProjectEvent, ProjectEffect, ProjectLifecycleTransitionId> = {
  "provisioning.all_scopes_self_checked.active": ({ projectId }) => ({
    state: { tag: "active", projectId },
    effects: [],
  }),
  "provisioning.self_check_failed.provisioning_failed": ({ projectId }, { step }) => ({
    state: { tag: "provisioning_failed", projectId, step },
    effects: [],
  }),
  "provisioning_failed.provision_retried.provisioning": ({ projectId }) => ({
    state: { tag: "provisioning", projectId },
    effects: [],
  }),
  "active.owner_suspend.suspended": ({ projectId }) => ({ state: { tag: "suspended", projectId }, effects: [] }),
  "suspended.owner_resume.active": ({ projectId }) => ({ state: { tag: "active", projectId }, effects: [] }),
  "active.owner_archive_t3.archived": archive,
  "suspended.owner_archive_t3.archived": archive,
  "provisioning_failed.owner_archive_t3.archived": archive,
};

export const projectTransition: Transition<ProjectState, ProjectEvent, ProjectEffect, InvalidTransition> = machine(
  projectLifecycleStep,
  guards,
  build,
);
