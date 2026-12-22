import type { Id } from "../common/Id.ts";
import type { SettingsPatchForMachine } from "./SettingsPatchForMachine.ts";

type Forbid<T, K extends PropertyKey> = Omit<T, K> & { readonly [P in K]?: never };

/**
 * A revision-checked machine settings update. Proof and grant requirements follow the touched keys.
 */
export type UpdateMachineSettings =
  | {
      expectedRevision: number;
      patch: Forbid<
        SettingsPatchForMachine,
        | "project.skills.source"
        | "pack.work_type.{id}.migrate_in_flight"
        | "user.release.canary_scope"
        | "user.release.promote_after"
        | "user.release.auto_rollback"
        | "intake.self_improvement.enabled"
        | "project.intake.untrusted_comments"
        | "project.release.on_partial"
        | "project.incident.auto_rollback"
        | "channel.spawn_on_ask"
        | "project.channel.steer_from_roles"
        | "user.attach.default_mode"
        | "project.attach.interactive_allowed"
        | "temporal.namespace_mode"
        | "observability.capture_content"
        | "decide.thresholds.{kind}"
        | "decide.ship_gate.quorum_voters"
      >;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      expectedRevision: number;
      patch: Forbid<SettingsPatchForMachine, "observability.capture_content" | "decide.ship_gate.quorum_voters">;
      privilegedGrantRef?: Id;
      stepUpProof: Id;
    }
  | { expectedRevision: number; patch: SettingsPatchForMachine; privilegedGrantRef: Id; stepUpProof: Id };
