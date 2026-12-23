import assert from "node:assert/strict";
import { test } from "node:test";
import { publishedChange } from "@acharapakha/factory-features/broker/activities";

const commit = (id: string, message: string) => ({ id, message });
const ticket = { identifier: "EX-12", id: "0b5f7a52-1111-4222-8333-444455556666" };
const quiet = { title: "Factory change", body: "Made by the factory.", branch: "factory/item-1" };

// Why: the repository can be public and the tracker is not. The owner must hear of every place that names the ticket.
test("each published place that names the ticket by code or address is listed once", () => {
  const texts = {
    commits: [commit("a", "EX-12: add a greeting"), commit("b", "Add a test"), commit("c", "See ex-12.")],
    names: ["notes/EX-12.md", "src/a.ts"],
    added: [
      { path: "src/a.ts", text: "// https://linear.app/example/issue/EX-12/say-hello\n// EX-12 again" },
      { path: "src/b.ts", text: `// issue/${ticket.id}` },
      { path: "src/c.ts", text: "nothing" },
    ],
  };
  assert.deepEqual(publishedChange(texts, ticket, quiet), {
    commits: texts.commits,
    ticketNamed: [
      { place: "commit message", name: "a" },
      { place: "commit message", name: "c" },
      { place: "file name", name: "notes/EX-12.md" },
      { place: "file", name: "src/a.ts" },
      { place: "file", name: "src/b.ts" },
    ],
  });
  const loud = { title: "EX-12", body: "Closes EX-12", branch: "factory/ex-12" };
  assert.deepEqual(
    publishedChange({ commits: [], names: [], added: [] }, ticket, loud).ticketNamed.map(({ place }) => place),
    ["title", "text", "branch"],
  );
});

// Why: a warning for another number or word would teach the owner to read past it.
test("a longer number or word is not the ticket's code", () => {
  const text = "EX-123 HEX-12 EX-1 EX 12 EX-12b";
  const texts = { commits: [commit("a", text)], names: [text], added: [{ path: "a", text }] };
  assert.deepEqual(publishedChange(texts, ticket, quiet).ticketNamed, []);
});
