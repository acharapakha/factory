// Entry ".": generated types and one `validate<Name>` per schema, the hand-written generics, and the
// cross-field rules that run after a schema check.
export * from "../generated/index.ts";
export type { Content } from "./generics.ts";
export { checkRules, RULES, type RuleContext, type RuleName, type RuleViolation } from "./rules.ts";
