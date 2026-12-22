import type { Id } from "../common/Id.ts";

/**
 * The result of releases.checkMigration.v1: the migration is compatible, with the authorization it needs and the evidence it owes, or the item must migrate first (MIGRATION_REQUIRED).
 */
export type MigrationDisposition =
  | {
      variant: "compatible";
      compatibilityEvidenceRef: Id;
      authorization: "rule" | "owner";
      ruleRef?: Id;
      evidenceObligationRefs: Id[];
    }
  | {
      variant: "migration_required";
      evidenceRef: Id;
    };
