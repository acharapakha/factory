import assert from "node:assert/strict";
import { test } from "node:test";
import { findLinearTeam } from "../src/index.ts";
import { agentOptions, FakeLinear, type Json, ORG, TEAM } from "./fake-agent.ts";

const docs = { key: "DOC", name: "Team Docs" };
const team = { id: TEAM, ...docs };
const row = { ...team, url: "https://linear.app/example/team/DOC/overview" };
const failed = { ok: false, code: "linear_login" };
// Linear refuses a list call with an unknown argument, so only `skip` can ask for a later page.
const offsetOf = (args: Json) => {
  assert.ok(typeof args === "object" && args !== null && !Array.isArray(args));
  for (const name of Object.keys(args)) assert.ok(["query", "limit", "skip", "select"].includes(name), name);
  return "skip" in args ? args.skip : undefined;
};

function search(answer: Json) {
  const fake = new FakeLinear();
  fake.tamper = ({ tool }) => (tool === "ListTeams" ? { answer } : {});
  return findLinearTeam("doc", agentOptions(fake));
}

test("a key or full name identifies one team in the signed-in workspace, regardless of case", async () => {
  for (const query of ["doc", "TEAM docs"]) {
    const fake = new FakeLinear();
    const options = agentOptions(fake, { organization: { id: "unused", slug: "unused" } });
    assert.deepEqual(await findLinearTeam(query, options), { ok: true, organization: ORG, team });
    assert.deepEqual(
      fake.admitted.map(({ tool }) => tool),
      ["GetCurrentUser", "ListTeams"],
    );
  }
});

test("no exact match gives the candidates and a key colliding with a full name gives both matches", async () => {
  const other = { key: "WEB", name: "Doc" };
  const page = { offset: 0, hasMore: false };
  const miss = { ok: false, code: "team_not_found" };
  assert.deepEqual(await search({ page: { ...page, count: 0 }, teams: [] }), { ...miss, matches: [] });
  assert.deepEqual(await findLinearTeam("docs", agentOptions(new FakeLinear())), { ...miss, matches: [docs] });
  const teams = [
    row,
    { ...row, ...other, id: "web", url: "https://linear.app/example/team/WEB" },
    { ...row, id: "draft", key: "DRAFT", url: "https://linear.app/example/team/DRAFT" },
  ];
  assert.deepEqual(await search({ page: { ...page, count: 3 }, teams }), {
    ok: false,
    code: "team_ambiguous",
    matches: [docs, other],
  });
});

test("team names count Unicode characters and invalid searches never start the agent", async () => {
  const name = "🦊".repeat(100);
  const fake = new FakeLinear();
  for (const invalid of [`${name}x`, " DOC", "doc\n"]) {
    assert.deepEqual(await findLinearTeam(invalid, agentOptions(fake)), failed);
  }
  assert.equal(fake.commands.length, 0);
  assert.deepEqual(await findLinearTeam(name, agentOptions(fake)), {
    ok: false,
    code: "team_not_found",
    matches: [docs],
  });
});

test("malformed or foreign answers never identify a team or disclose upstream text", async () => {
  const page = { offset: 0, count: 1, hasMore: false };
  for (const change of [{ count: 2 }, { offset: 1 }, { totalCount: 2 }])
    assert.deepEqual(await search({ page: { ...page, ...change }, teams: [row] }), failed);
  for (const change of [
    { url: "https://linear.app/other/team/DOC" },
    { id: "" },
    { key: "?" },
    { name: "private\ntext" },
    { name: "x".repeat(101) },
    { extra: "private" },
  ])
    assert.deepEqual(await search({ page, teams: [{ ...row, ...change }] }), failed);
  // A key names one team, so the owner could not choose between these.
  const twice = [row, { ...row, id: "other", name: "Other" }];
  assert.deepEqual(await search({ page: { ...page, count: 2 }, teams: twice }), failed);
  const fake = new FakeLinear();
  fake.tamper = () => ({
    answer: { user: { id: "id", role: "admin", organization: { ...ORG, slug: "bad/address" } } },
  });
  assert.deepEqual(await findLinearTeam("doc", agentOptions(fake)), failed);
  assert.equal(fake.commands.length, 1);
});

test("team search reads later pages before deciding there is one exact match", async () => {
  const fake = new FakeLinear();
  fake.tamper = ({ tool, calledArgs }) => {
    if (tool !== "ListTeams") return {};
    const offset = offsetOf(calledArgs) === 1 ? 1 : 0;
    return {
      answer: {
        page: { offset, count: 1, totalCount: 2, hasMore: offset === 0 },
        teams: [
          offset === 0
            ? { ...row, id: "web", key: "WEB", name: "Docs Web", url: "https://linear.app/example/team/WEB" }
            : row,
        ],
      },
    };
  };
  assert.deepEqual(await findLinearTeam("doc", agentOptions(fake)), { ok: true, organization: ORG, team });
  assert.deepEqual(
    fake.admitted.slice(1).map(({ args }) => offsetOf(args)),
    [undefined, 1],
  );
});

test("a team search still incomplete at the page cap is ambiguous and offers every team it saw, exact ones first", async () => {
  const fake = new FakeLinear();
  fake.tamper = ({ tool, calledArgs }) => {
    if (tool !== "ListTeams") return {};
    const offset = Number(offsetOf(calledArgs) ?? 0);
    return {
      answer: {
        page: { offset, count: 1, hasMore: true },
        teams: [
          {
            ...row,
            id: `team-${offset}`,
            ...(offset === 2 ? {} : { key: `DOC${offset}`, url: `https://linear.app/example/team/DOC${offset}` }),
          },
        ],
      },
    };
  };
  const others = ["DOC0", "DOC1", "DOC3", "DOC4"].map((key) => ({ ...docs, key }));
  assert.deepEqual(await findLinearTeam("doc", agentOptions(fake)), {
    ok: false,
    code: "team_ambiguous",
    matches: [docs, ...others],
  });
  assert.equal(fake.admitted.length, 7);
});

test("the exact key finds its team even when the search is cut off, unless a team seen has that name", async () => {
  const found = { ...row, type: "Team", entityName: "Team" };
  const many = (first: object, entities: Json[] = [found]) => {
    const fake = new FakeLinear();
    fake.tamper = ({ tool, calledArgs }) => {
      if (tool === "RetrieveEntities") return { answer: { entities } };
      if (tool !== "ListTeams") return {};
      const offset = Number(offsetOf(calledArgs) ?? 0);
      const key = `DOC${offset}`;
      const team = { ...row, id: key, key, url: `https://linear.app/example/team/${key}`, ...(offset === 0 && first) };
      return { answer: { page: { offset, count: 1, hasMore: true }, teams: [team] } };
    };
    return fake;
  };
  const fake = many({});
  assert.deepEqual(await findLinearTeam("doc", agentOptions(fake)), { ok: true, organization: ORG, team });
  assert.deepEqual(fake.admitted.at(-1), {
    tool: "RetrieveEntities",
    args: { entities: [{ type: "Team", id: "doc" }], selectByType: { Team: { name: true, key: true, url: true } } },
  });
  // The answer must be one team, the one asked for, and the same as in the list.
  const other = { ...found, id: "other", key: "WEB", url: "https://linear.app/example/team/WEB" };
  for (const entities of [[found, other], [other], [{ ...found, id: "DOC0" }]])
    assert.deepEqual(await findLinearTeam("doc", agentOptions(many({}, entities))), failed);
  const both = await findLinearTeam("doc", agentOptions(many({ name: "Doc" })));
  assert.ok(!both.ok && "matches" in both);
  assert.equal(both.code, "team_ambiguous");
  assert.deepEqual(both.matches.slice(0, 2), [{ key: "DOC0", name: "Doc" }, docs]);
});

test("team lookup compares canonically equivalent names", async () => {
  for (const [query, name] of [
    ["E\u0301quipe", "Équipe"],
    ["Équipe", "E\u0301quipe"],
  ] as const) {
    const fake = new FakeLinear();
    const named = { ...team, name };
    fake.tamper = ({ tool }) =>
      tool === "ListTeams"
        ? { answer: { page: { offset: 0, count: 1, hasMore: false }, teams: [{ ...row, ...named }] } }
        : {};
    assert.deepEqual(await findLinearTeam(query, agentOptions(fake)), { ok: true, organization: ORG, team: named });
  }
});

test("team names with invisible or direction characters and URLs for other teams are refused", async () => {
  for (const change of [
    { name: "Doc\u200b" },
    { name: "\u202eDoc" },
    { url: "https://linear.app/example/team/OTHER/overview" },
  ]) {
    assert.deepEqual(
      await search({ page: { offset: 0, count: 1, hasMore: false }, teams: [{ ...row, ...change }] }),
      failed,
      JSON.stringify(change),
    );
  }
});

test("team and workspace identifiers must fit a project file", async () => {
  assert.deepEqual(
    await search({ page: { offset: 0, count: 1, hasMore: false }, teams: [{ ...row, id: "_team" }] }),
    failed,
  );
  const fake = new FakeLinear();
  fake.tamper = ({ tool }) =>
    tool === "GetCurrentUser"
      ? {
          answer: {
            user: { id: "account", role: "admin", organization: { id: "i".repeat(64), slug: "s".repeat(64) } },
          },
        }
      : {};
  assert.deepEqual(await findLinearTeam("doc", agentOptions(fake)), failed);
  assert.deepEqual(
    fake.admitted.map(({ tool }) => tool),
    ["GetCurrentUser"],
  );
});

// Count the calls that reached Linear, even if the agent later reports a failure.
test("the real gate admits only the requested ListTeams query, exactly once", async () => {
  const fake = new FakeLinear();
  fake.attempts = (given) =>
    given.tool === "ListTeams"
      ? [
          { tool: "GetCurrentUser", args: given.args },
          { tool: "ListTeams", args: { query: "other", select: { name: true, key: true, url: true } } },
          given,
          given,
        ]
      : [given];
  assert.deepEqual(await findLinearTeam("DOC", agentOptions(fake)), failed);
  assert.deepEqual(fake.admitted.slice(1), [
    { tool: "ListTeams", args: { query: "DOC", select: { name: true, key: true, url: true } } },
  ]);
});
