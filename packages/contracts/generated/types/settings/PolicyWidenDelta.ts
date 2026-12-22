import type { Id } from "../common/Id.ts";
import type { Instant } from "../common/Instant.ts";
import type { SettingsValues } from "./SettingsValues.ts";

/**
 * An explicit project widening of one policy key relative to the pack preset baseline; never above a stricter user value.
 */
export type PolicyWidenDelta =
  | {
      widen: true;
      targetKey: "policy.preset";
      fromBaseline: SettingsValues["policy.preset"];
      toValue: SettingsValues["policy.preset"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "policy.approval.t2_quorum_allowed";
      fromBaseline: SettingsValues["policy.approval.t2_quorum_allowed"];
      toValue: SettingsValues["policy.approval.t2_quorum_allowed"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "approvals.approver";
      fromBaseline: SettingsValues["approvals.approver"];
      toValue: SettingsValues["approvals.approver"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "project.ship_gate.policy";
      fromBaseline: SettingsValues["project.ship_gate.policy"];
      toValue: SettingsValues["project.ship_gate.policy"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "project.boundary";
      fromBaseline: SettingsValues["project.boundary"];
      toValue: SettingsValues["project.boundary"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "project.trust.sources";
      fromBaseline: SettingsValues["project.trust.sources"];
      toValue: SettingsValues["project.trust.sources"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "taint.pinned_dependencies";
      fromBaseline: SettingsValues["taint.pinned_dependencies"];
      toValue: SettingsValues["taint.pinned_dependencies"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "ci.tainted_mode";
      fromBaseline: SettingsValues["ci.tainted_mode"];
      toValue: SettingsValues["ci.tainted_mode"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "project.ci.runners";
      fromBaseline: SettingsValues["project.ci.runners"];
      toValue: SettingsValues["project.ci.runners"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "research.sensitive_web";
      fromBaseline: SettingsValues["research.sensitive_web"];
      toValue: SettingsValues["research.sensitive_web"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "research.release.max_bytes";
      fromBaseline: SettingsValues["research.release.max_bytes"];
      toValue: SettingsValues["research.release.max_bytes"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "research.trusted_origins";
      fromBaseline: SettingsValues["research.trusted_origins"];
      toValue: SettingsValues["research.trusted_origins"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "policy.research.mode";
      fromBaseline: SettingsValues["policy.research.mode"];
      toValue: SettingsValues["policy.research.mode"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    }
  | {
      widen: true;
      targetKey: "project.knowledge.shared_scopes";
      fromBaseline: SettingsValues["project.knowledge.shared_scopes"];
      toValue: SettingsValues["project.knowledge.shared_scopes"];
      reason: string;
      citationRef: Id;
      expiresAt?: Instant;
    };
