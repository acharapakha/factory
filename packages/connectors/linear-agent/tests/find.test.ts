import assert from "node:assert/strict";
import { test } from "node:test";
import { findLinearTeam } from "../src/index.ts";
import { agentOptions, FakeLinear, type Json, ORG, TEAM } from "./fake-agent.ts";

const docs = { key: "DOC", name: "Team Docs" };
const team = { id: TEAM, ...docs };
const row = { ...team, url: "https://linear.app/example/team/DOC/overview" };
const failed = { ok: false, code: "linear_login" };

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
  const teams = [row, { ...row, ...other, id: "web" }, { ...row, id: "draft", key: "DRAFT" }];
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

test("a partial, malformed or foreign answer never identifies a team or discloses upstream text", async () => {
  const page = { offset: 0, count: 1, hasMore: false };
  for (const change of [{ hasMore: true }, { count: 2 }, { offset: 1 }, { totalCount: 2 }])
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
  const fake = new FakeLinear();
  fake.tamper = () => ({
    answer: { user: { id: "id", role: "admin", organization: { ...ORG, slug: "bad/address" } } },
  });
  assert.deepEqual(await findLinearTeam("doc", agentOptions(fake)), failed);
  assert.equal(fake.commands.length, 1);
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
