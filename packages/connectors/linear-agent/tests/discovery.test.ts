import { describe, expect, it } from "bun:test";
import { linearAgentCalls, listLinearTeams } from "@acharapakha/factory-connectors/linear-agent";
import { agentOptions, FakeLinear, type Json, ORG, TEAM } from "./fake-agent.ts";

const docs = { id: TEAM, key: "DOC", name: "Team Docs" };
const web = { id: "web", key: "WEB", name: "Website" };
const row = (team: typeof docs) => ({ ...team, url: `https://linear.app/${ORG.slug}/team/${team.key}/overview` });
const select = { key: true, name: true, url: true };

function answering(answer: (skip: number) => Json) {
  const fake = new FakeLinear();
  fake.tamper = ({ tool, calledArgs }) => {
    if (tool !== "ListTeams") return {};
    if (!(typeof calledArgs === "object" && calledArgs !== null && !Array.isArray(calledArgs))) expect.unreachable();
    return { answer: answer("skip" in calledArgs ? Number(calledArgs.skip) : 0) };
  };
  return fake;
}

describe("discovery", () => {
  it("one team is listed with its organization, through the real gate and without a search word", async () => {
    const fake = new FakeLinear();
    fake.attempts = (given) => [given];
    expect(await listLinearTeams(agentOptions(fake))).toStrictEqual({
      ok: true,
      organization: ORG,
      connectorInstanceId: `linear:agent:${ORG.id}:${ORG.slug}`,
      teams: [docs],
      complete: true,
    });
    expect(fake.admitted.slice(1)).toStrictEqual([{ tool: "ListTeams", args: { select } }]);
  });

  it("checks quota before each discovery process", async () => {
    const fake = new FakeLinear();
    let reads = 0;
    const calls = linearAgentCalls({
      async read() {
        return { limit: ++reads === 1 ? 0 : Date.now() + 60_000, outage: 0 };
      },
      async reject() {},
    });
    expect(await listLinearTeams({ ...agentOptions(fake), calls })).toEqual({ ok: false, code: "linear_login" });
    expect(fake.admitted.map(({ tool }) => tool)).toEqual(["GetCurrentUser"]);
    expect(reads).toBe(2);
  });

  it("passes a cancelled discovery through to the running process", async () => {
    const controller = new AbortController();
    let cancelled = false;
    const result = await listLinearTeams({
      ...agentOptions(new FakeLinear()),
      signal: controller.signal,
      async run({ signal }) {
        controller.abort();
        cancelled = signal.aborted;
        signal.throwIfAborted();
        throw new Error("Expected cancellation");
      },
    });
    expect(result).toEqual({ ok: false, code: "linear_login" });
    expect(cancelled).toBe(true);
  });

  it("several teams over two pages make one complete list", async () => {
    const fake = answering((skip) => ({
      totalCount: 2,
      page: { offset: skip, count: 1, hasMore: skip === 0 },
      teams: [row(skip === 0 ? docs : web)],
    }));
    expect(await listLinearTeams(agentOptions(fake))).toStrictEqual({
      ok: true,
      organization: ORG,
      connectorInstanceId: `linear:agent:${ORG.id}:${ORG.slug}`,
      teams: [docs, web],
      complete: true,
    });
    expect(fake.admitted.slice(1).map(({ args }) => args)).toStrictEqual([{ select }, { limit: 50, skip: 1, select }]);
  });

  it("a list still unfinished at the page cap says that it is incomplete", async () => {
    const team = (skip: number) => ({ id: `team-${skip}`, key: `T${skip}`, name: `Team ${skip}` });
    const fake = answering((skip) => ({ page: { offset: skip, count: 1, hasMore: true }, teams: [row(team(skip))] }));
    expect(await listLinearTeams(agentOptions(fake))).toStrictEqual({
      ok: true,
      organization: ORG,
      connectorInstanceId: `linear:agent:${ORG.id}:${ORG.slug}`,
      teams: [0, 1, 2, 3, 4].map(team),
      complete: false,
    });
    if (fake.admitted.length !== 6) expect.unreachable();
  });

  it("a contradictory answer lists nothing", async () => {
    const fake = answering((skip) => ({
      totalCount: 2,
      page: { offset: skip, count: 1, hasMore: skip === 0 },
      teams: [row(docs)],
    }));
    expect(await listLinearTeams(agentOptions(fake))).toStrictEqual({ ok: false, code: "linear_login" });
  });

  it("an empty later page after a page that promised more lists nothing", async () => {
    const fake = answering((skip) => ({
      page: { offset: skip, count: skip === 0 ? 1 : 0, hasMore: skip === 0 },
      teams: skip === 0 ? [row(docs)] : [],
    }));
    expect(await listLinearTeams(agentOptions(fake))).toStrictEqual({ ok: false, code: "linear_login" });
  });

  it("two different totals in one answer list nothing", async () => {
    const fake = answering(() => ({
      totalCount: 1,
      page: { offset: 0, count: 1, totalCount: 2, hasMore: false },
      teams: [row(docs)],
    }));
    expect(await listLinearTeams(agentOptions(fake))).toStrictEqual({ ok: false, code: "linear_login" });
  });
});
