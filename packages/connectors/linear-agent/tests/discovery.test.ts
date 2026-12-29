import assert from "node:assert/strict";
import { test } from "node:test";
import { listLinearTeams } from "../src/index.ts";
import { agentOptions, FakeLinear, type Json, ORG, TEAM } from "./fake-agent.ts";

const docs = { id: TEAM, key: "DOC", name: "Team Docs" };
const web = { id: "web", key: "WEB", name: "Website" };
const row = (team: typeof docs) => ({ ...team, url: `https://linear.app/${ORG.slug}/team/${team.key}/overview` });
const select = { key: true, name: true, url: true };

function answering(answer: (skip: number) => Json) {
  const fake = new FakeLinear();
  fake.tamper = ({ tool, calledArgs }) => {
    if (tool !== "ListTeams") return {};
    assert.ok(typeof calledArgs === "object" && calledArgs !== null && !Array.isArray(calledArgs));
    return { answer: answer("skip" in calledArgs ? Number(calledArgs.skip) : 0) };
  };
  return fake;
}

test("one team is listed with its organization, through the real gate and without a search word", async () => {
  const fake = new FakeLinear();
  fake.attempts = (given) => [given];
  assert.deepEqual(await listLinearTeams(agentOptions(fake)), {
    ok: true,
    organization: ORG,
    connectorInstanceId: `linear:agent:${ORG.id}:${ORG.slug}`,
    teams: [docs],
    complete: true,
  });
  assert.deepEqual(fake.admitted.slice(1), [{ tool: "ListTeams", args: { select } }]);
});

test("several teams over two pages make one complete list", async () => {
  const fake = answering((skip) => ({
    totalCount: 2,
    page: { offset: skip, count: 1, hasMore: skip === 0 },
    teams: [row(skip === 0 ? docs : web)],
  }));
  assert.deepEqual(await listLinearTeams(agentOptions(fake)), {
    ok: true,
    organization: ORG,
    connectorInstanceId: `linear:agent:${ORG.id}:${ORG.slug}`,
    teams: [docs, web],
    complete: true,
  });
  assert.deepEqual(
    fake.admitted.slice(1).map(({ args }) => args),
    [{ select }, { limit: 50, skip: 1, select }],
  );
});

test("a list still unfinished at the page cap says that it is incomplete", async () => {
  const team = (skip: number) => ({ id: `team-${skip}`, key: `T${skip}`, name: `Team ${skip}` });
  const fake = answering((skip) => ({ page: { offset: skip, count: 1, hasMore: true }, teams: [row(team(skip))] }));
  assert.deepEqual(await listLinearTeams(agentOptions(fake)), {
    ok: true,
    organization: ORG,
    connectorInstanceId: `linear:agent:${ORG.id}:${ORG.slug}`,
    teams: [0, 1, 2, 3, 4].map(team),
    complete: false,
  });
  assert.equal(fake.admitted.length, 6);
});

test("a contradictory answer lists nothing", async () => {
  const fake = answering((skip) => ({
    totalCount: 2,
    page: { offset: skip, count: 1, hasMore: skip === 0 },
    teams: [row(docs)],
  }));
  assert.deepEqual(await listLinearTeams(agentOptions(fake)), { ok: false, code: "linear_login" });
});

test("an empty later page after a page that promised more lists nothing", async () => {
  const fake = answering((skip) => ({
    page: { offset: skip, count: skip === 0 ? 1 : 0, hasMore: skip === 0 },
    teams: skip === 0 ? [row(docs)] : [],
  }));
  assert.deepEqual(await listLinearTeams(agentOptions(fake)), { ok: false, code: "linear_login" });
});

test("two different totals in one answer list nothing", async () => {
  const fake = answering(() => ({
    totalCount: 1,
    page: { offset: 0, count: 1, totalCount: 2, hasMore: false },
    teams: [row(docs)],
  }));
  assert.deepEqual(await listLinearTeams(agentOptions(fake)), { ok: false, code: "linear_login" });
});
