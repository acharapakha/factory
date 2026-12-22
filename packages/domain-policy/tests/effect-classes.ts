// The v1 effect classes of the design's reach table, as connector declarations, with the live facts under which
// each one stays at its declared floor. Floors, shipping and caller-controlled fields are the table's.
import type { EffectDeclaration } from "@acharapakha/factory-contracts";
import type { LiveFacts, TriggeredPath } from "../src/index.ts";

type Floor = EffectDeclaration["reach_floor"];

function decl(
  effectClass: string,
  reach_floor: Floor,
  shipping: boolean,
  live_facts: readonly string[],
  caller_controlled: readonly string[] = [],
  tier: EffectDeclaration["tier"] = "T1",
): EffectDeclaration {
  return {
    effectClass,
    reach_floor,
    shipping,
    caller_controlled: [...caller_controlled],
    live_facts: [...live_facts],
    triggers_executor: { probe: "workflow_triggers_for_ref", on_unknown: "project_active" },
    absenceAuthoritativeAfter: "5m",
    tier,
  };
}

const REPO = ["repo_visibility", "audience", "triggers_executor", "integrations"];

/** One declaration per row of the reach table. */
export const EFFECT_CLASSES: readonly EffectDeclaration[] = [
  decl("workspace_edit", "local", false, [], [], "T0"),
  decl("host_mirror_fetch", "local", false, [], [], "T0"),
  decl("ledger_write", "local", false, [], [], "T0"),
  decl("lease", "local", false, [], [], "T1"),
  decl("pipeline_send", "project_inert", false, ["recipient_egress"], ["text"]),
  decl("git_push", "project_inert", false, REPO),
  decl("open_pr", "project_inert", false, REPO, ["body"]),
  decl("pr_comment", "project_inert", false, ["repo_visibility", "audience", "integrations"], ["body"]),
  decl("tracker_status", "project_inert", false, ["audience", "integrations"]),
  decl("tracker_create_from_plan", "project_inert", false, ["audience", "integrations"]),
  decl("owner_notification", "project_inert", false, ["audience"], ["text"]),
  decl("merge_protected", "project_active", true, REPO, [], "T3"),
  decl("deploy", "project_active", true, ["audience"], [], "T3"),
  decl("publish_public", "outside", true, [], [], "T3"),
  decl("public_repo_write", "outside", false, ["repo_visibility"], ["body"]),
  decl("web_fetch", "outside", false, [], ["url"], "T0"),
  decl("web_search", "outside", false, [], ["query"], "T0"),
  decl("new_egress_domain", "outside", false, [], ["host"], "T2"),
  decl("dependency_fetch_frozen", "project_inert", false, []),
  decl("dependency_fetch_new", "outside", false, [], ["name"], "T2"),
];

export const CONTAINED: TriggeredPath = { listedRunner: true, probeCurrent: true, destinationsInside: true };

/** Every fact as safe as it can be: the destination inside, private, project audience, nothing triggered. */
export const SAFE: LiveFacts = {
  destination: "inside",
  repo_visibility: "private",
  audience: "project",
  triggers_executor: [],
  integrations: [],
  recipient_egress: false,
};

export const REACHES: readonly Floor[] = ["local", "project_inert", "project_active", "outside"];

export function rank(r: Floor): number {
  return REACHES.indexOf(r);
}
