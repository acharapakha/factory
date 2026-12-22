import type { CommandId } from "../common/CommandId.ts";
import type { Id } from "../common/Id.ts";
import type { SettingsPatchForMachine } from "./SettingsPatchForMachine.ts";
import type { SettingsPatchForProject } from "./SettingsPatchForProject.ts";
import type { SettingsPatchForRole } from "./SettingsPatchForRole.ts";
import type { SettingsPatchForSession } from "./SettingsPatchForSession.ts";
import type { SettingsPatchForStage } from "./SettingsPatchForStage.ts";
import type { SettingsPatchForUser } from "./SettingsPatchForUser.ts";
import type { SettingsPatchForWorkType } from "./SettingsPatchForWorkType.ts";

/**
 * A write of one settings layer (settings.write.v1); the patch type follows the layer. Human and client identities only.
 */
export type SettingsWriteCommand =
  | {
      commandId: CommandId;
      layer: "machine";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForMachine;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "user";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForUser;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "project";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForProject;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "work_type";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForWorkType;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "role";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForRole;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "stage";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForStage;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    }
  | {
      commandId: CommandId;
      layer: "session";
      scopeId: Id;
      expectedRevision: number;
      patch: SettingsPatchForSession;
      privilegedGrantRef?: Id;
      stepUpProof?: Id;
    };
