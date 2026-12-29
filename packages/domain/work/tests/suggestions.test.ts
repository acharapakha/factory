// The one block of suggestions that a retro report holds in its findings.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readSuggestions } from "../src/index.ts";

const suggestion = {
  title: "Run the lint before the commit",
  happened: ["TICKET-12"],
  cost: "One return",
  change: "Add a hook",
  expect: "Fewer returns",
  number: "returns",
  kind: "change",
};
const own = { kind: "instruction", name: "AGENTS.md", text: "Run the lint.\n```sh\npnpm run lint\n```\n" };
const block = (text: string) => `\`\`\`json\n${text}\n\`\`\``;
const report = (...suggestions: unknown[]) => `Found:\n\n${block(JSON.stringify({ version: 1, suggestions }))}\n`;

test("reads a list of none and of three, one with its own file", () => {
  assert.deepEqual(readSuggestions(report()), []);
  const three = [suggestion, { ...suggestion, kind: "setting" }, { ...suggestion, kind: "factory", own }];
  assert.deepEqual(readSuggestions(report(...three)), three);
});

test("gives nothing for any other form", () => {
  const refused = {
    four: report(suggestion, suggestion, suggestion, suggestion),
    "two blocks": report() + report(),
    "no block": "Found nothing.",
    "open block": '```json\n{"version":1,"suggestions":[]}',
    "broken JSON": block('{"version":1,"suggestions":[}'),
    "other version": block('{"version":2,"suggestions":[]}'),
    "unknown field": report({ ...suggestion, extra: "" }),
    "unknown number": report({ ...suggestion, number: "speed" }),
    "unknown kind": report({ ...suggestion, kind: "other" }),
    "no ticket": report({ ...suggestion, happened: [] }),
    "empty title": report({ ...suggestion, title: " " }),
    "own on another kind": report({ ...suggestion, own }),
    "unknown own kind": report({ ...suggestion, kind: "factory", own: { ...own, kind: "tool" } }),
  };
  for (const [name, findings] of Object.entries(refused)) assert.equal(readSuggestions(findings), undefined, name);
});
