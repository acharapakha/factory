import { describe, expect, it } from "bun:test";
import { findLinearTeam } from "@acharapakha/factory-connectors/linear-agent";
import { agentOptions, FakeLinear, type Json, ORG, TEAM } from "./fake-agent.ts";

const docs = { key: "DOC", name: "Team Docs" };
const team = { id: TEAM, ...docs };
const settings = {
  connector: "connector-linear",
  connectorInstanceId: `linear:agent:${ORG.id}:${ORG.slug}`,
  allowedTeamIds: [TEAM],
};
const row = { ...team, url: "https://linear.app/example/team/DOC/overview" };
const failed = { ok: false, code: "linear_login" };
// Linear refuses a list call with an unknown argument, so only `skip` can ask for a later page.
const offsetOf = (args: Json) => {
  if (!(typeof args === "object" && args !== null && !Array.isArray(args))) expect.unreachable();
  for (const name of Object.keys(args))
    if (!["query", "limit", "skip", "select"].includes(name)) expect.unreachable(name);
  return "skip" in args ? args.skip : undefined;
};

function search(answer: Json) {
  const fake = new FakeLinear();
  fake.tamper = ({ tool }) => (tool === "ListTeams" ? { answer } : {});
  return findLinearTeam("doc", agentOptions(fake));
}

describe("find", () => {
  it("a key or full name identifies one team in the signed-in workspace, regardless of case", async () => {
    for (const query of ["doc", "TEAM docs"]) {
      const fake = new FakeLinear();
      const options = agentOptions(fake, { organization: { id: "unused", slug: "unused" } });
      expect(await findLinearTeam(query, options)).toStrictEqual({ ok: true, organization: ORG, team, settings });
      expect(fake.admitted.map(({ tool }) => tool)).toStrictEqual(["GetCurrentUser", "ListTeams"]);
    }
  });

  it("no exact match gives the candidates and a key colliding with a full name gives both matches", async () => {
    const other = { key: "WEB", name: "Doc" };
    const page = { offset: 0, hasMore: false };
    const miss = { ok: false, code: "team_not_found" };
    expect<unknown>(await search({ page: { ...page, count: 0 }, teams: [] })).toStrictEqual({ ...miss, matches: [] });
    expect<unknown>(await findLinearTeam("docs", agentOptions(new FakeLinear()))).toStrictEqual({
      ...miss,
      matches: [docs],
    });
    const teams = [
      row,
      { ...row, ...other, id: "web", url: "https://linear.app/example/team/WEB" },
      { ...row, id: "draft", key: "DRAFT", url: "https://linear.app/example/team/DRAFT" },
    ];
    expect(await search({ page: { ...page, count: 3 }, teams })).toStrictEqual({
      ok: false,
      code: "team_ambiguous",
      matches: [docs, other],
    });
  });

  it("team names count Unicode characters and invalid searches never start the agent", async () => {
    const name = "🦊".repeat(100);
    const fake = new FakeLinear();
    for (const invalid of [`${name}x`, " DOC", "doc\n"]) {
      expect<unknown>(await findLinearTeam(invalid, agentOptions(fake))).toStrictEqual(failed);
    }
    if (fake.commands.length !== 0) expect.unreachable();
    expect(await findLinearTeam(name, agentOptions(fake))).toStrictEqual({
      ok: false,
      code: "team_not_found",
      matches: [],
    });
  });

  it("malformed or foreign answers never identify a team or disclose upstream text", async () => {
    const page = { offset: 0, count: 1, hasMore: false };
    for (const change of [{ count: 2 }, { offset: 1 }, { totalCount: 2 }])
      expect<unknown>(await search({ page: { ...page, ...change }, teams: [row] })).toStrictEqual(failed);
    for (const change of [
      { url: "https://linear.app/other/team/DOC" },
      { id: "" },
      { key: "?" },
      { name: "private\ntext" },
      { name: "x".repeat(101) },
      { extra: "private" },
    ])
      expect<unknown>(await search({ page, teams: [{ ...row, ...change }] })).toStrictEqual(failed);
    // A key names one team, so the owner could not choose between these.
    const twice = [row, { ...row, id: "other", name: "Other" }];
    expect<unknown>(await search({ page: { ...page, count: 2 }, teams: twice })).toStrictEqual(failed);
    const fake = new FakeLinear();
    fake.tamper = () => ({
      answer: { user: { id: "id", role: "admin", organization: { ...ORG, slug: "bad/address" } } },
    });
    expect<unknown>(await findLinearTeam("doc", agentOptions(fake))).toStrictEqual(failed);
    if (fake.commands.length !== 1) expect.unreachable();
  });

  it("team search reads later pages before deciding there is one exact match", async () => {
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
    expect(await findLinearTeam("doc", agentOptions(fake))).toStrictEqual({
      ok: true,
      organization: ORG,
      team,
      settings,
    });
    expect(fake.admitted.slice(1).map(({ args }) => offsetOf(args))).toStrictEqual([undefined, 1]);
  });

  it("a team search still incomplete at the page cap is ambiguous and offers every team it saw, exact ones first", async () => {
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
    expect(await findLinearTeam("doc", agentOptions(fake))).toStrictEqual({
      ok: false,
      code: "team_ambiguous",
      matches: [docs, ...others],
    });
    if (fake.admitted.length !== 6) expect.unreachable();
  });

  it("suggestions hold the words that were asked for, whatever Linear returns", async () => {
    const other = { ...row, id: "web", key: "WEB", name: "Website", url: "https://linear.app/example/team/WEB" };
    const near = { ...row, id: "near", key: "DOCS", url: "https://linear.app/example/team/DOCS" };
    const page = { offset: 0, count: 2, hasMore: false };
    const { ok, ...rest } = await search({ page, teams: [other, near] });
    if (ok) expect.unreachable();
    expect(rest).toStrictEqual({ code: "team_not_found", matches: [{ key: "DOCS", name: docs.name }] });
  });

  it("team lookup compares canonically equivalent names", async () => {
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
      expect(await findLinearTeam(query, agentOptions(fake))).toStrictEqual({
        ok: true,
        organization: ORG,
        team: named,
        settings,
      });
    }
  });

  it("team names with invisible or direction characters and URLs for other teams are refused", async () => {
    for (const change of [
      { name: "Doc\u200b" },
      { name: "\u202eDoc" },
      { url: "https://linear.app/example/team/OTHER/overview" },
    ]) {
      expect<unknown>(
        await search({ page: { offset: 0, count: 1, hasMore: false }, teams: [{ ...row, ...change }] }),
        JSON.stringify(change),
      ).toStrictEqual(failed);
    }
  });

  it("team and workspace identifiers must fit a project file", async () => {
    expect<unknown>(
      await search({ page: { offset: 0, count: 1, hasMore: false }, teams: [{ ...row, id: "_team" }] }),
    ).toStrictEqual(failed);
    const fake = new FakeLinear();
    fake.tamper = ({ tool }) =>
      tool === "GetCurrentUser"
        ? {
            answer: {
              user: { id: "account", role: "admin", organization: { id: "i".repeat(64), slug: "s".repeat(64) } },
            },
          }
        : {};
    expect<unknown>(await findLinearTeam("doc", agentOptions(fake))).toStrictEqual(failed);
    expect(fake.admitted.map(({ tool }) => tool)).toStrictEqual(["GetCurrentUser"]);
  });

  // Count the calls that reached Linear, even if the agent later reports a failure.
  it("the real gate admits only the requested ListTeams query, exactly once", async () => {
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
    expect<unknown>(await findLinearTeam("DOC", agentOptions(fake))).toStrictEqual(failed);
    expect(fake.admitted.slice(1)).toStrictEqual([
      { tool: "ListTeams", args: { query: "DOC", select: { name: true, key: true, url: true } } },
    ]);
  });
});
