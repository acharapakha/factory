// The one way to read a project file, for its setup and for each start of the factory.
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { isAlias, isNode, LineCounter, parseDocument, visit } from "yaml";

export function mapping(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

export function readProjectYaml(text: string) {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines, prettyErrors: false, stringKeys: true });
  const problem = doc.errors[0] ?? doc.warnings[0];
  if (problem) return err({ code: "invalid_yaml", line: lines.linePos(problem.pos[0]).line });
  let invalid: number | undefined;
  visit(doc, (_, node) => {
    if (isNode(node) && (node.tag || node.anchor || isAlias(node))) {
      invalid = node.range?.[0] ?? 0;
      return visit.BREAK;
    }
    return undefined;
  });
  if (invalid !== undefined) return err({ code: "unsupported_yaml", line: lines.linePos(invalid).line });
  return ok({ doc, lines });
}

/** Whether a program with its own login may approve what no rule calls critical. Undefined when it isn't true or false. */
export function passthroughOf(input: unknown): boolean | undefined {
  if (!mapping(input)) return undefined;
  const { passthrough = false } = input;
  return typeof passthrough === "boolean" ? passthrough : undefined;
}

/** The paths whose change always waits for the owner. Undefined when the value is no list of patterns. */
export function criticalPathsOf(input: unknown): string[] | undefined {
  if (!mapping(input)) return undefined;
  const { criticalPaths = [] } = input;
  const named = (path: unknown): path is string => typeof path === "string" && path !== "";
  return Array.isArray(criticalPaths) && criticalPaths.every(named) ? criticalPaths : undefined;
}
