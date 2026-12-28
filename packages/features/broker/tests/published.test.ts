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
  assert.deepEqual(
    publishedChange({ commits: [], names: [], added: [] }, ticket, loud).ticketNamed.map(({ place }) => place),
    ["title", "text", "branch"],
  );
});

// Why: a host can show a message in the encoding that the commit declares, and the stored bytes can say something else.
test("a message is searched in both its forms", () => {
  const texts = {
    commits: [
      { ...commit("a", "fix \u2014EX-12"), declared: { encoding: "SHIFT_JIS", text: "fix \u7ab6\u5fc3X-12" } },
      { ...commit("b", "fix"), declared: { encoding: "other", text: "EX-12" } },
      { ...commit("c", "fix"), declared: { encoding: "unknown", text: null } },
    ],
    names: [],
    added: [],
  };
  const { ticketNamed } = publishedChange(texts, ticket, quiet);
  assert.deepEqual(
    ticketNamed.map(({ name }) => name),
    ["a", "b"],
  );
});

// Why: a warning for another number or word would teach the owner to read past it.
test("a longer number or word is not the ticket's code", () => {
  const text = "EX-123 HEX-12 EX-1 EX 12 EX-12b";
  const texts = { commits: [commit("a", text)], names: [text], added: [{ path: "a", text }] };
  assert.deepEqual(publishedChange(texts, ticket, quiet).ticketNamed, []);
});

const home = (root: string, separator = "/", name = "fixture-person") => ["", root, name, "notes"].join(separator);

test("private path findings identify the place without repeating the path", () => {
  const hidden = home("Users", "%2f");
  const texts = {
    commits: [
      commit("a", `See ${home("home", "\\/")}`),
      { ...commit("b", "Change"), declared: { encoding: "other", text: `D:${home("Users", "%5C")}` } },
    ],
    names: [hidden],
    added: [
      { path: "notes", text: `at ${home("Users", "//")}` },
      { path: hidden, text: `C:${home("USERS", "\\\\", "agent person")}` },
    ],
  };
  const rendered = { title: home("Users"), body: home("home"), branch: `X:${home("Users", "\\")}` };
  const result = publishedChange(texts, ticket, rendered);
  assert.deepEqual(result.privatePaths, [
    { place: "title" },
    { place: "text" },
    { place: "branch" },
    { place: "commit message", name: "a" },
    { place: "commit message", name: "b" },
    { place: "file name" },
    { place: "file", name: "notes" },
    { place: "file" },
  ]);
  const both = publishedChange({ ...texts, names: [`${hidden}-${ticket.identifier}`] }, ticket, rendered);
  assert.equal(both.ticketNamed[0]?.name, "[withheld]");
});

test("web addresses, relative paths and stand-ins are clear after a search", () => {
  const text = [
    `https://example.org${home("home")}`,
    `.${home("Users")}`,
    `src${home("home")}`,
    ...["a", "agent", "other", "sandbox", "some", "task", "x", "node", "runner", "ubuntu", "user"].map((name) =>
      home("home", "/", name),
    ),
    `C:${home("Users", "\\", "agent")}`,
  ].join(" ");
  assert.deepEqual(
    publishedChange({ commits: [], names: [], added: [{ path: "a", text }] }, ticket, quiet).privatePaths,
    [],
  );
});

test("the worker's home is private anywhere, up to the end of its name", () => {
  const name = "fixture.person";
  const local = ["", "Users", name].join("/");
  const paths = [
    `5${local}`,
    `-isystem${local}`,
    `https://example.org/@fs${local}`,
    `file%3A%2F%2F%2Fusers%2f${name}`,
    `Users%255C%252F${name}`,
    ["", "USERS", name.toUpperCase(), "work"].join("-"),
    ["Users", name].join("\\\\"),
    `/Users/\u001b[01;31m\u001b[K${name}\u001b[m\u001b[K/work`,
    "-Users-fixture-person-work",
    `-isystem${local}\n[main] built`,
    `-isystem/Users${"/".repeat(40)}${name}`,
  ];
  // The dashes of a folder's name count only between dashes. A long run of separators must not end the search.
  const others = [`5${local}a`, `5${local}2`, `5${local.replace(".", "x")}`, `5${local.replace(".", "-")}`];
  const long = ["-", "/"].map((sign) => `Users\u001b[K${sign.repeat(8 * 1024 * 1024)}`);
  const commits = [...paths, ...others, ...long].map((text, i) => commit(String(i), text));
  const found = publishedChange({ commits, names: [], added: [] }, ticket, quiet, local);
  assert.deepEqual(
    found.privatePaths,
    paths.map((_, i) => ({ place: "commit message", name: String(i) })),
  );
});

test("a colour code, a dot in the name or a mounted disk cannot hide another home", () => {
  for (const title of [
    `\u001b[31m${home("home")}\u001b[0m`,
    ["", "home", "fixture.person"].join("/"),
    ["", "mnt", "c", "Users", "home", "README.md"].join("/"),
    ...[
      "/mnt/c",
      "/var",
      "/Volumes/disk",
      "/Volumes/Test Disk",
      "-I/Volumes/disk",
      "/System/Volumes/Data",
      "/mnt/backup",
      "/media/person/disk",
      "/media/person/Test Disk",
    ].flatMap((folder) => ["home", "Users"].map((root) => folder + home(root))),
  ])
    assert.deepEqual(publishedChange({ commits: [], names: [], added: [] }, ticket, { ...quiet, title }).privatePaths, [
      { place: "title" },
    ]);
});

test("nested paths, file endings and common stand-ins are clear", () => {
  const names = [
    ["", "src", "home", "index.ts"].join("/"),
    ["", "api", "Users", "list"].join("/"),
    ["", "Volumes", "disk", "api", "Users", "list"].join("/"),
    ["", "mnt", "c", "project", "home", "dashboard"].join("/"),
    ["", "home", "index.html"].join("/"),
    ...["app", "circleci", "vscode", "you", "me", "name", "username"].map((name) => home("home", "/", name)),
    home("home", "-", "app"),
  ];
  const local = ["", "home", "app"].join("/");
  assert.deepEqual(publishedChange({ commits: [], names, added: [] }, ticket, quiet, local).privatePaths, []);
});
