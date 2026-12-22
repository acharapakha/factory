/**
 * A work-type pack's declarative definition: stages and the edges between them (with caps), required outputs, human checkpoints, permitted effect classes, completion predicates, termination outcomes, linked-item admission rules and lineage rules. Predicates and edge targets are closed unions, so an unknown predicate fails the schema. The pack validator (the work-* rules in src/rules-work.ts) rejects missing references, invalid edges, unreachable stages, a required output or checkpoint no completion predicate checks, and any path to a successful termination that bypasses the stage of a required output or checkpoint.
 */
export interface WorkDefinition {
  schemaVersion: number;
  typeId: string;
  version: string;
  initialStage: string;
  /**
   * @minItems 1
   */
  stages: {
    stageId: string;
  }[];
  /**
   * Routes out of a stage on an exit outcome. A capped edge names the edge taken above its cap (onCap), never a silent skip. A spawn edge starts a linked item; a task edge is a detour inside the stage.
   */
  edges: {
    edgeId: string;
    from: string;
    onOutcome: string;
    to:
      | {
          variant: "stage";
          stageId: string;
        }
      | {
          variant: "terminate";
          outcomeId: string;
        }
      | {
          variant: "spawn";
          typeId: string;
        }
      | {
          variant: "task";
          role: string;
        };
    cap?: number;
    onCap?: string;
  }[];
  requiredOutputs: {
    outputId: string;
    stageId: string;
  }[];
  humanCheckpoints: {
    checkpointId: string;
    stageId: string;
  }[];
  permittedEffectClasses: string[];
  /**
   * What must hold, with committed evidence, before the item completes successfully.
   */
  completionPredicates: (
    | {
        variant: "output_committed";
        outputId: string;
      }
    | {
        variant: "checkpoint_passed";
        checkpointId: string;
      }
  )[];
  /**
   * @minItems 1
   */
  terminationOutcomes: {
    outcomeId: string;
    successful: boolean;
  }[];
  /**
   * How linked items are admitted. A route spawn is automatic and bound to its spawn edge; a proposed follow-up is admitted only when the owner accepts it.
   */
  linkedAdmissionRules: (
    | {
        variant: "route_spawn";
        typeId: string;
        edgeId: string;
      }
    | {
        variant: "proposed_follow_up";
        typeId: string;
      }
  )[];
  /**
   * Every spawn consumes one level of lineage depth; references and dependency links consume none.
   */
  lineageRules: {
    maximumDepth: number;
  };
}
