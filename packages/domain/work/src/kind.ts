// What a kind of work does, read from its stages and their bindings and never from its name.
import type { WorkTypePackEntry } from "@acharapakha/factory-contracts";
import { err, ok, type Result } from "@acharapakha/factory-contracts/kernel";

/** A change that ships, a read-only report, or one sentence why the kind can't run. */
export function kindOfWork({
  definition,
  stageBindings,
}: Pick<WorkTypePackEntry, "definition" | "stageBindings">): Result<
  { readonly variant: "change"; readonly reviewed: boolean } | { readonly variant: "report" },
  string
> {
  if (definition.requiredOutputs.length) return err("it requires outputs, which are not recorded yet");
  if (definition.humanCheckpoints.length) return err("it has checkpoints, which are not carried yet");
  if (definition.completionPredicates.length) return err("it has completion conditions, which are not checked yet");
  if (
    !definition.permittedEffectClasses.length &&
    stageBindings.length > 0 &&
    stageBindings.every(
      ({ primaryRole, gates, permittedEffectClasses, parallelism }) =>
        primaryRole === "researcher" && !gates.length && !permittedEffectClasses.length && parallelism === "single",
    )
  )
    return ok({ variant: "report" });
  let writes = false;
  let ships = false;
  let reviewed = false;
  for (const { stageId, primaryRole, gates, parallelism } of stageBindings) {
    if (parallelism !== "single") return err(`stage ${stageId} runs more than one agent`);
    const unsupported = gates.filter((gate) => stageId !== "ship" || gate !== "ship_gate");
    if (unsupported.length)
      return err(`stage ${stageId} needs gates that are not carried yet: ${unsupported.join(", ")}`);
    if (stageId === "implement") writes = primaryRole === "lead";
    else if (stageId === "ship") ships = gates.includes("ship_gate");
    else if (stageId === "review" && primaryRole === "validator") reviewed = true;
    else if (primaryRole === "lead") return err(`stage ${stageId} is a second writing stage`);
    else return err(`stage ${stageId} has the role ${primaryRole}, and only a review by the validator can be added`);
  }
  if (!writes) return err("it needs a stage implement with the role lead, which writes the change");
  if (!ships) return err("it needs a stage ship with the ship gate");
  const successes = new Set(
    definition.terminationOutcomes.filter(({ successful }) => successful).map(({ outcomeId }) => outcomeId),
  );
  for (const { from, to } of definition.edges)
    if (from !== "ship" && to.variant === "terminate" && successes.has(to.outcomeId))
      return err(`stage ${from} ends the work as delivered, which only ship may do`);
  if (reviewed) {
    // Every stage that the start or the writer reaches without passing the review.
    const reached = new Set([definition.initialStage, "implement"]);
    for (const stageId of reached) {
      if (stageId === "review") continue;
      for (const { from, to } of definition.edges)
        if (from === stageId && to.variant === "stage") reached.add(to.stageId);
    }
    if (reached.has("ship")) return err("a way leads to ship around the review");
  }
  return ok({ variant: "change", reviewed });
}
