import { describe, expect, it } from "bun:test";
import { publishedChange } from "@acharapakha/factory-features/broker/activities";

const commit = (id: string, message: string) => ({ id, message });
const ticket = { identifier: "EX-12", id: "0b5f7a52-1111-4222-8333-444455556666" };
const quiet = { title: "Factory change", body: "Made by the factory.", branch: "factory/item-1" };
const local = ["", "Users", "fixture.person"].join("/");

describe("published", () => {
  // Why: the repository can be public and the tracker is not. The owner must hear of every place that names the ticket.
  it("each published place that names the ticket by code or address is listed once", () => {
    const texts = {
      commits: [commit("a", "EX-12: add a greeting"), commit("b", "Add a test"), commit("c", "See ex-12.")],
      names: ["notes/EX-12.md", "src/a.ts"],
      added: [
        { path: "src/a.ts", text: "// https://linear.app/example/issue/EX-12/say-hello\n// EX-12 again" },
        { path: "src/b.ts", text: `// issue/${ticket.id}` },
        { path: "src/c.ts", text: "nothing" },
      ],
    };
    expect(publishedChange(texts, ticket, quiet, local)).toStrictEqual({
      commits: texts.commits,
      privatePaths: [],
      ticketNamed: [
        { place: "commit message", name: "a" },
        { place: "commit message", name: "c" },
        { place: "file name", name: "notes/EX-12.md" },
        { place: "file", name: "src/a.ts" },
        { place: "file", name: "src/b.ts" },
      ],
    });
    const loud = { title: "EX-12", body: "Closes EX-12", branch: "factory/ex-12" };
    expect(
      publishedChange({ commits: [], names: [], added: [] }, ticket, loud, local).ticketNamed.map(({ place }) => place),
    ).toStrictEqual(["title", "text", "branch"]);
  });

  // Why: a host can show a message in the encoding that the commit declares, and the stored bytes can say something else.
  it("a message is searched in both its forms", () => {
    const texts = {
      commits: [
        { ...commit("a", "fix \u2014EX-12"), declared: { encoding: "SHIFT_JIS", text: "fix \u7ab6\u5fc3X-12" } },
        { ...commit("b", "fix"), declared: { encoding: "other", text: "EX-12" } },
        { ...commit("c", "fix"), declared: { encoding: "unknown", text: null } },
      ],
      names: [],
      added: [],
    };
    const { ticketNamed } = publishedChange(texts, ticket, quiet, local);
    expect(ticketNamed.map(({ name }) => name)).toStrictEqual(["a", "b"]);
  });

  // Why: a warning for another number or word would teach the owner to read past it.
  it("a longer number or word is not the ticket's code", () => {
    const text = "EX-123 HEX-12 EX-1 EX 12 EX-12b";
    const texts = { commits: [commit("a", text)], names: [text], added: [{ path: "a", text }] };
    expect(publishedChange(texts, ticket, quiet, local).ticketNamed).toStrictEqual([]);
  });

  it("the worker's home folder is found in every place, and the place is named without the path", () => {
    const hidden = `file://${local}/notes`;
    const texts = {
      commits: [
        commit("a", `See ${hidden}`),
        { ...commit("b", "Change"), declared: { encoding: "other", text: hidden } },
        commit("c", "Read notes from home"),
      ],
      names: [hidden, "notes"],
      added: [
        { path: "notes", text: hidden },
        { path: hidden, text: hidden },
        { path: "clean", text: "https://example.org/home/notes" },
      ],
    };
    const result = publishedChange(texts, ticket, { title: hidden, body: hidden, branch: hidden }, local);
    expect(result.privatePaths).toStrictEqual([
      { place: "title" },
      { place: "text" },
      { place: "branch" },
      { place: "commit message", name: "a" },
      { place: "commit message", name: "b" },
      { place: "file name" },
      { place: "file", name: "notes" },
      { place: "file" },
    ]);
    const both = publishedChange({ ...texts, names: [`${hidden}-${ticket.identifier}`] }, ticket, quiet, local);
    expect(both.ticketNamed[0]?.name).toBe("[withheld]");
  });
});
