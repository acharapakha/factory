import { describe, expect, it } from "bun:test";
import { digest } from "@acharapakha/factory-contracts/digest";
import { projectText } from "@acharapakha/factory-contracts/words";
import {
  connections,
  draftProjectFile,
  machineDefaults,
  newProjectFile,
  parseProjectFileWithLaunch,
} from "@acharapakha/factory-features/projects/api";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import type { TrackerFindResult } from "@acharapakha/factory-ports/work-source";
import { findTrackerTeam, teamProblem } from "../src/bindings/project-find.ts";
import type { TrackerEntry } from "../src/bindings/trackers.ts";

type Match = Extract<TrackerFindResult, { ok: true }>;
const website = { id: "team-website", key: "WEB", name: "Website" };
const linearSettings = {
  connector: "connector-linear",
  connectorInstanceId: "linear:agent:org:example",
  allowedTeamIds: [website.id],
};
const linear: Match = { ok: true, team: website, settings: linearSettings };
const own: Match = {
  ok: true,
  team: { ...website, id: "project-1" },
  settings: { connector: "connector-vikunja", connectorInstanceId: "vikunja:example", allowedTeamIds: ["project-1"] },
};
const miss = { ok: false, code: "team_not_found", matches: [] } as const;
const entry = (match: Match, title: string, find: TrackerEntry["find"]): TrackerEntry => ({
  id: match.settings.connector,
  title,
  connect: () => () => undefined,
  ...(find && { find }),
});

describe("project team discovery", () => {
  // Why: A project can be added from a team that exists only on an own tracker.
  it("finds the own tracker's team and settings", async () => {
    const list = [entry(linear, "Linear", async () => miss), entry(own, "Vikunja", async () => own)];
    expect(await findTrackerTeam("Website", list)).toEqual(own);
  });

  // Why: Two trackers can use the same team name and key, and both choices must survive the public refusal.
  it("refuses ambiguity and gives both tracker titles", async () => {
    const list = [entry(linear, "Linear", async () => linear), entry(own, "Vikunja", async () => own)];
    const result = await findTrackerTeam("Website", list);
    if (result.ok) expect.unreachable();
    const problem = teamProblem(result);
    expect(problem).toEqual({
      ok: false,
      code: "team_ambiguous",
      matches: [
        { key: "WEB", name: "Linear: Website" },
        { key: "WEB-2", name: "Vikunja: Website" },
      ],
    });
    const text = projectText({
      state: "refused",
      name: "website",
      problem: { step: "checking", code: problem.code, matches: [...(problem.matches ?? [])] },
    });
    expect(text).toContain('"Linear: Website", "Vikunja: Website"');
  });

  // Why: A qualified retry asks just the selected tracker, using the team name without the title.
  it("finds a qualified team", async () => {
    const asked: string[] = [];
    const list = [
      entry(linear, "Linear", async () => {
        asked.push("Linear");
        return linear;
      }),
      entry(own, "Vikunja", async (query) => {
        asked.push(query);
        return query === "Website" ? own : miss;
      }),
    ];
    expect(await findTrackerTeam("Vikunja: Website", list)).toEqual(own);
    expect(asked).toEqual(["Website"]);
  });

  // Why: An absent, signed-out or failing tracker cannot mask another tracker's match.
  it("keeps a match even if another tracker gives no answer", async () => {
    for (const find of [
      undefined,
      async () => undefined,
      async () => ({ ok: false, code: "linear_login" }) as const,
      async () => {
        throw new Error("Tracker unavailable");
      },
    ]) {
      expect(
        await findTrackerTeam("Website", [entry(linear, "Linear", find), entry(own, "Vikunja", async () => own)]),
      ).toEqual(own);
    }
    expect(await findTrackerTeam("Website", [entry(linear, "Linear", async () => miss)])).toEqual(miss);
    expect(await findTrackerTeam("Website", [entry(linear, "Linear", async () => undefined)])).toEqual({
      ok: false,
      code: "linear_login",
    });
  });

  // Why: The Linear discovery route must write exactly the same draft as supplying the old settings directly.
  it("preserves the Linear project file", async () => {
    const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
    const codeHost = {
      connector: "connector-github",
      connectorInstanceId: "github:gh:github.com:octo",
      externalRepoId: "octo:docs",
      baseRef: "main",
    };
    const first = newProjectFile(
      { projectId: "11111111-aaaa-4111-8111-111111111111", codeHost, tracker: linearSettings },
      defaults,
    );
    const parsed = parseProjectFileWithLaunch(first, defaults);
    if (!parsed.ok) expect.unreachable();
    const { configuration, provider, profileId, workType, allowedTeamIds, settings, values, profiles, legacy } =
      parsed.value.project;
    const setup = { configuration, provider, profileId, workType, allowedTeamIds };
    const stored = {
      digest: digest(JSON.parse(JSON.stringify({ setup, settings, ...(!legacy && { profiles }) }))),
      values,
    };
    const projectId = "22222222-aaaa-4222-8222-222222222222";
    const prior = draftProjectFile(parsed.value, defaults, stored, {
      projectId,
      ...connections(codeHost, linearSettings),
    });
    const found = await findTrackerTeam("Website", [
      entry(linear, "Linear", async () => linear),
      entry(own, "Vikunja", async () => miss),
    ]);
    if (!found.ok || !prior) expect.unreachable();
    const current = draftProjectFile(parsed.value, defaults, stored, {
      projectId,
      ...connections(codeHost, found.settings),
    });
    expect(current?.text).toBe(prior.text);
  });
});
