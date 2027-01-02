// The one way to read a project file, for its setup and for each start of the factory.
import { err, ok } from "@acharapakha/factory-contracts/kernel";
import { type Document, isAlias, isNode, LineCounter, parseDocument, visit } from "yaml";

export function mapping(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

export function checkProjectYamlDocument(doc: Document, lines: LineCounter) {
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

export function readProjectYaml(text: string) {
  const lines = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lines, prettyErrors: false, stringKeys: true });
  return checkProjectYamlDocument(doc, lines);
}
