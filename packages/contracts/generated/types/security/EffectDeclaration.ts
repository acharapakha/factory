/**
 * What a connector declares for one effect class. reach_floor is a minimum that live facts may only raise. caller_controlled is required, so an empty list is always explicit. Unknown executor consequences are never classified below project_active. absenceAuthoritativeAfter is the settle time after which the probe may report an authoritative absence, or never.
 */
export interface EffectDeclaration {
  effectClass: string;
  reach_floor: "local" | "project_inert" | "project_active" | "outside";
  shipping: boolean;
  /**
   * The payload fields the caller may set freely; empty only when written as [].
   */
  caller_controlled: string[];
  live_facts: string[];
  triggers_executor: {
    probe: string;
    on_unknown: "project_active" | "outside";
  };
  probe?: string;
  /**
   * A fixed-length duration (the pattern of common Duration without mo, since a month has no fixed length), or never when absence can never be established.
   */
  absenceAuthoritativeAfter: string;
  tier: "T0" | "T1" | "T2" | "T3";
}
