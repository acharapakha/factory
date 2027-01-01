import { describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { findModels, PROVIDERS } from "@acharapakha/factory-connectors/providers";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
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
import { RuntimeFault } from "@acharapakha/factory-ports/worker-runtime";
import { folderTracker } from "../src/bindings/folder-tracker.ts";
import { changeTeamLookup, editProject } from "../src/bindings/project-edit.ts";
import { addTeamSummary, findTrackerTeam, teamProblem } from "../src/bindings/project-find.ts";
import { modelDiscovery, readProjectModelChoices } from "../src/bindings/project-models.ts";
import { requestKey, requestPaths } from "../src/bindings/project-requests.ts";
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

it("writes every offered model and effort and leaves no draft for an unlisted pair", async () => {
  const folder = await mkdtemp(join(await realpath(tmpdir()), "factory-model-discovery-"));
  try {
    const logins = deviceLogins(folder, fileSecretStore);
    const token = (await logins.create("desk"))();
    const login = await logins.clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const env = { FACTORY_TOKEN: token, FACTORY_LOGIN_ROOT: folder };
    const projectId = crypto.randomUUID();
    const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
    const automatic = newProjectFile(
      {
        projectId,
        codeHost: {
          connector: "connector-github",
          connectorInstanceId: "github:gh:github.com:octo",
          externalRepoId: "octo:docs",
          baseRef: "main",
        },
        tracker: linearSettings,
      },
      defaults,
    );
    const text = `${automatic}provider: claude\nprofileId: main\nmodel: claude-latest\neffort: high\n`;
    const [claude, codex, agy] = PROVIDERS;
    const discover = modelDiscovery(env, (options) =>
      findModels({
        ...options,
        providers: [
          {
            ...claude,
            find: () => "stand-in",
            models: async () => [
              {
                model: "claude-latest",
                effort: "medium",
                efforts: ["low", "medium", "high", "xhigh", "max"],
                tier: "strong",
                strengths: [],
                description: "",
                beyondPlan: false,
              },
              { model: "claude-fast", effort: "low", tier: "fast", strengths: [], description: "", beyondPlan: false },
              { model: "claude-extra", effort: "high", tier: "deep", strengths: [], description: "", beyondPlan: true },
            ],
          },
          {
            ...codex,
            find: () => "stand-in",
            models: async (_program, _signal, onKnownModels) => {
              onKnownModels?.([
                {
                  model: "gpt-6-sol",
                  effort: "medium",
                  efforts: ["medium", "high"],
                  tier: "strong",
                  strengths: [],
                  description: "",
                  beyondPlan: false,
                },
              ]);
              throw new RuntimeFault("auth", "login_missing");
            },
          },
          {
            ...agy,
            find: () => "stand-in",
            models: async () => {
              throw new RuntimeFault("auth", "login_missing");
            },
          },
        ],
      }),
    );
    const choices = await readProjectModelChoices(env, discover)(text, projectId);
    expect(choices?.providerProblems).toEqual(
      expect.arrayContaining([
        { provider: "codex", reason: "Sign in to the provider with a subscription." },
        { provider: "agy", reason: "Sign in to the provider with a subscription." },
      ]),
    );
    expect(choices?.models.find(({ id }) => id === "gpt-6-sol")).toMatchObject({
      efforts: ["medium", "high"],
      unavailable: "Sign in to the provider with a subscription.",
    });
    expect(choices?.models.find(({ id }) => id === "claude-latest")?.efforts).toEqual([
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ]);
    expect(choices?.models.find(({ id }) => id === "claude-extra")?.unavailable).toMatch(/costs extra/);
    const signedOut = await readProjectModelChoices(env, discover)(
      text.replace("provider: claude", "provider: agy").replace("model: claude-latest", "model: gemini-saved"),
      projectId,
    );
    expect(signedOut?.models.find(({ id }) => id === "gemini-saved")).toEqual({
      id: "gemini-saved",
      name: "Gemini Saved",
      provider: "agy",
      efforts: ["high"],
      unavailable: "Sign in to the provider with a subscription.",
    });
    const edit = async (change: { model: string; effort: string }) => {
      const {
        principalScopeId,
        actor: { instanceId },
      } = login.value;
      const identity = { instanceId, principalScopeId, requestId: crypto.randomUUID() };
      const paths = requestPaths(folder, requestKey(identity));
      await writeFile(
        paths.request,
        JSON.stringify({
          ...identity,
          name: "docs",
          since: new Date().toISOString(),
          change: { projectId, ...change },
        }),
        { mode: 0o600 },
      );
      await writeFile(paths.earlier, text, { mode: 0o600 });
      await editProject([paths.request], env, (path) => readFile(path, "utf8"), {}, discover);
      return paths;
    };
    const usable = choices?.models.filter(({ unavailable }) => !unavailable) ?? [];
    expect(usable).toHaveLength(2);
    for (const { id, efforts } of usable) {
      for (const effort of efforts) {
        const { draft } = await edit({ model: id, effort });
        const parsed = parseProjectFileWithLaunch(await readFile(draft, "utf8"), defaults);
        expect(parsed.ok && parsed.value.project.model).toEqual({ model: id, effort });
      }
    }
    for (const change of [
      { model: "claude-typo", effort: "high" },
      { model: "claude-latest", effort: "unknown" },
      { model: "claude-extra", effort: "high" },
    ]) {
      const { found, draft } = await edit(change);
      expect(JSON.parse(await readFile(found, "utf8"))).toEqual({ ok: false, code: "model_choice_unavailable" });
      await expect(readFile(draft, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

describe("project team discovery", () => {
  it("finds a qualified tickets folder and refuses missing folders and links", async () => {
    const data = await mkdtemp(join(await realpath(tmpdir()), "factory-folder-discovery-"));
    try {
      const folder = join(data, "tickets", "Notes");
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, "1.md"), "# First ticket\n");
      await symlink(folder, join(data, "tickets", "Link"));
      const tracker = folderTracker({ FACTORY_DATA_ROOT: data });
      const list = [tracker, entry(linear, "Linear", async () => linear)];
      expect(await findTrackerTeam("Notes", list)).toEqual(linear);
      const find = (name: string) => findTrackerTeam(`${tracker.title}: ${name}`, list);
      for (const name of ["Missing", "Link", "../Notes"])
        expect(await find(name)).toMatchObject({ ok: false, code: "tracker_unreadable" });
      const result = await find("Notes");
      if (!result.ok) expect.unreachable();
      expect(result.settings).toEqual({
        connector: tracker.id,
        connectorInstanceId: "folder:Notes",
        allowedTeamIds: ["Notes"],
      });
      const reader = tracker.connect()(result.settings);
      expect(await reader?.listQueue()).toMatchObject({
        ok: true,
        value: { complete: true, tickets: [{ key: "NOTES-1", category: "unstarted" }] },
      });
    } finally {
      await rm(data, { recursive: true, force: true });
    }
  });

  // Why: A project can be added from a team that exists only on an own tracker.
  it("finds the own tracker's team and settings", async () => {
    const list = [entry(linear, "Linear", async () => miss), entry(own, "Vikunja", async () => own)];
    expect(await findTrackerTeam("Website", list)).toEqual(own);
  });

  it("names the own tracker in the add summary and keeps the Linear team name", () => {
    const list = [entry(linear, "Linear", async () => linear), entry(own, "Vikunja", async () => own)];
    expect(addTeamSummary(own, list)).toEqual({ key: "WEB", name: "Vikunja: Website" });
    expect(addTeamSummary(linear, list)).toEqual({ key: "WEB", name: "Website" });
  });

  // Why: the confirmation must still identify the tracker when its team's full name cannot fit.
  it("shows the qualified team key when the qualified team name exceeds the contract", () => {
    const name = "W".repeat(100);
    const long = { ...own, team: { ...own.team, name } };
    expect(addTeamSummary(long, [entry(long, "Vikunja", async () => long)])).toEqual({
      key: "WEB",
      name: "Vikunja: WEB",
    });
  });

  // Why: a team on another tracker with the same name must not affect a project's change.
  it("asks only the project's tracker when both trackers have the same team name", async () => {
    const asked: string[] = [];
    const list = [
      entry(linear, "Linear", async (name) => {
        asked.push(`Linear: ${name}`);
        return linear;
      }),
      entry(own, "Vikunja", async (name) => {
        asked.push(`Vikunja: ${name}`);
        return own;
      }),
    ];
    for (const match of [linear, own]) {
      const find = await changeTeamLookup(match.settings.connector, {}, { trackers: list });
      expect(await find("Website")).toEqual(match);
    }
    expect(asked).toEqual(["Linear: Website", "Vikunja: Website"]);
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
      step: "ticket_tracker",
      matches: [
        { key: "WEB", name: "Linear: Website" },
        { key: "WEB-2", name: "Vikunja: Website" },
      ],
    });
    const text = projectText({
      state: "refused",
      name: "website",
      problem: { step: problem.step ?? "checking", code: problem.code, matches: [...(problem.matches ?? [])] },
    });
    expect(text).toContain('"Linear: Website", "Vikunja: Website"');
  });

  // Why: A colon or repeated name within one tracker must preserve the old refusal verbatim.
  it("keeps the original single-tracker refusal", async () => {
    const matches = ["WEB", "SITE"].map((key) => ({ key, name: "Web: Site" }));
    const result = await findTrackerTeam("Web: Site", [
      entry(linear, "Linear", async () => ({ ok: false, code: "team_ambiguous", matches })),
      entry(own, "Vikunja", async () => miss),
    ]);
    if (result.ok) expect.unreachable();
    expect(teamProblem(result)).toEqual({ ok: false, code: "team_ambiguous", matches });
    expect(
      projectText({
        name: "website",
        state: "refused",
        linearTeam: "Web: Site",
        problem: { step: "checking", code: result.code, matches },
      }),
    ).toBe(
      '"Web: Site" does not name exactly one Linear team. Ask again with the key of the right one: WEB ("Web: Site"), SITE ("Web: Site").',
    );
  });

  // Why: A name can collide with a name or key outside the original results, so every displayed choice must round-trip.
  it("selects the exact team when each displayed choice is retried", async () => {
    const wanted = { ...own.team, name: "Daily" };
    for (const [key, name] of [
      ["ELSE", "DAILY"],
      ["DAILY", "Other"],
    ] as const) {
      const teams = [wanted, { id: "project-2", key, name }];
      const list = [
        entry(linear, "Linear", async () => linear),
        entry(own, "Vikunja", async (query) => {
          const exact = teams.filter(({ key, name }) =>
            [key, name].some((word) => word.toLowerCase() === query.toLowerCase()),
          );
          const [team] = exact;
          if (team && exact.length === 1)
            return { ok: true, team, settings: { ...own.settings, allowedTeamIds: [team.id] } };
          return exact.length ? { ok: false, code: "team_ambiguous", matches: exact } : miss;
        }),
      ];
      const result = await findTrackerTeam("WEB", list);
      if (result.ok) expect.unreachable();
      const problem = teamProblem(result);
      const text = projectText({
        name: "website",
        state: "refused",
        problem: { step: problem.step ?? "checking", code: problem.code, matches: [...(problem.matches ?? [])] },
      });
      const shown = Array.from(text.matchAll(/"([^"]+)"/g), ([, choice]) => choice ?? "");
      expect(shown).toEqual(["Linear: Website", "Vikunja: WEB"]);
      const selected = await Promise.all(shown.map((choice) => findTrackerTeam(choice, list)));
      expect(selected).toEqual([linear, { ...own, team: wanted }]);
    }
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
