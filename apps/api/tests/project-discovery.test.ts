import { describe, expect, it, jest } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deviceLogins } from "@acharapakha/factory-connectors/client-auth-file";
import { PROVIDERS } from "@acharapakha/factory-connectors/providers";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { digest } from "@acharapakha/factory-contracts/digest";
import { projectText } from "@acharapakha/factory-contracts/words";
import {
  connections,
  draftProjectFile,
  machineDefaults,
  newProjectFile,
  parseProjectFileWithLaunch,
  withModels,
} from "@acharapakha/factory-features/projects/api";
import { loadPacks } from "@acharapakha/factory-platform/packs";
import type { TrackerFindResult } from "@acharapakha/factory-ports/work-source";
import { folderTracker } from "../src/bindings/folder-tracker.ts";
import { linearTracker } from "../src/bindings/linear-tracker.ts";
import { changeTeamLookup, editProject } from "../src/bindings/project-edit.ts";
import { addTeamSummary, findTrackerTeam, teamProblem } from "../src/bindings/project-find.ts";
import { backgroundModelDiscovery, modelDiscovery, readProjectModelChoices } from "../src/bindings/project-models.ts";
import { type ProjectSettingsChange, requestKey, requestPaths } from "../src/bindings/project-requests.ts";
import { projectTeamNames } from "../src/bindings/project-team-names.ts";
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

async function namedTeams(read: () => Promise<{ id: string; name?: string }[]>) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const teams = await read();
    if (teams.every(({ name }) => name !== undefined)) return teams;
    await Bun.sleep(5);
  }
  throw new Error("Background lookup did not supply the team names.");
}

it("refreshes model discovery on startup, provider file changes and a read after an hour", async () => {
  const HOME = await mkdtemp(join(tmpdir(), "factory-model-discovery-"));
  const stop = new AbortController();
  jest.useFakeTimers({ doNotFake: ["setImmediate"] });
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  try {
    let calls = 0;
    const pending = Promise.withResolvers<void>();
    const program = join(HOME, "codex");
    await mkdir(join(HOME, ".codex"));
    const auth = join(HOME, ".codex", "auth.json");
    const lookup = backgroundModelDiscovery({ HOME, FACTORY_CODEX_PROGRAM: program }, stop.signal, {
      find: async () => {
        if (++calls === 1) writeFileSync(auth, "{}");
        if (calls === 4) await pending.promise;
        return [];
      },
    });
    await flush();
    expect(calls).toBe(1);
    expect(lookup()?.checkedAt).toBeDefined();

    await writeFile(join(HOME, ".claude.json"), "{}");
    await mkdir(join(HOME, ".gemini", "antigravity-cli"), { recursive: true });
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(calls).toBe(1);

    await writeFile(auth, '{"signedIn":true}');
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(calls).toBe(2);

    await writeFile(program, "");
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(calls).toBe(3);
    const previous = lookup();

    jest.setSystemTime(Date.now() + 60 * 60 * 1_000);
    expect(lookup()).toBe(previous);
    expect(lookup()).toBe(previous);
    await flush();
    expect(calls).toBe(4);
    expect(lookup()).toBe(previous);
    pending.resolve();
    await flush();
    expect(lookup()?.checkedAt).not.toBe(previous?.checkedAt);
  } finally {
    stop.abort();
    jest.useRealTimers();
    await rm(HOME, { recursive: true, force: true });
  }
});

it("observes an own provider's program and retries transient failures only when read", async () => {
  const HOME = await mkdtemp(join(tmpdir(), "factory-own-models-"));
  const stop = new AbortController();
  jest.useFakeTimers({ doNotFake: ["setImmediate"] });
  const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
  try {
    const path = join(HOME, "own-provider");
    const ownProvider = {
      ...PROVIDERS[0],
      id: "own-provider",
      find: (env: Readonly<Record<string, string | undefined>>) => {
        expect(env).toEqual({ HOME, PATH: undefined });
        return existsSync(path) ? path : undefined;
      },
    };
    let calls = 0;
    const lookup = backgroundModelDiscovery({ HOME, FACTORY_OWN_ROOT: HOME }, stop.signal, {
      loadOwn: async () => [ownProvider],
      find: async ({ providers, unavailable }) => {
        expect(providers).toContain(ownProvider);
        switch (++calls) {
          case 1:
            unavailable?.(ownProvider.id, "not_installed");
            return [];
          case 3:
            unavailable?.(ownProvider.id, "unreadable");
            return [];
          case 4:
            unavailable?.(ownProvider.id, "not_signed_in");
            return [];
          default:
            return [
              {
                id: ownProvider.id,
                title: ownProvider.title,
                program: path,
                models: [
                  {
                    model: "example",
                    effort: "medium",
                    tier: "strong",
                    strengths: [],
                    description: "",
                    beyondPlan: false,
                  },
                ],
              },
            ];
        }
      },
    });
    await flush();
    expect(lookup()?.models).toEqual([]);
    await writeFile(path, "installed");
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(calls).toBe(2);
    expect(lookup()?.models[0]?.unavailable).toBeUndefined();

    await writeFile(path, "updated");
    jest.advanceTimersByTime(30_000);
    await flush();
    expect(calls).toBe(3);
    const previous = lookup();
    expect(previous?.models[0]).toMatchObject({ id: "example", unavailable: expect.any(String) });

    jest.advanceTimersByTime(30_000);
    await flush();
    expect(calls).toBe(3);
    expect(lookup()).toBe(previous);
    expect(lookup()).toBe(previous);
    await flush();
    expect(calls).toBe(4);
    expect(lookup()?.models[0]?.unavailable).toMatch(/Sign in/);

    jest.advanceTimersByTime(30_000);
    lookup();
    await flush();
    expect(calls).toBe(5);
    expect(lookup()?.models[0]?.unavailable).toBeUndefined();
  } finally {
    stop.abort();
    jest.useRealTimers();
    await rm(HOME, { recursive: true, force: true });
  }
});

it("shares a slow Linear team read between projects and later lists", async () => {
  const plugin = await mkdtemp(join(tmpdir(), "factory-linear-teams-"));
  try {
    await mkdir(join(plugin, ".claude-plugin"));
    await writeFile(join(plugin, ".claude-plugin/plugin.json"), JSON.stringify({ name: "test" }));
    await writeFile(
      join(plugin, ".mcp.json"),
      JSON.stringify({
        mcpServers: { linear: { url: "https://mcp.linear.app/mcp" } },
      }),
    );
    let lookups = 0;
    let quotaReads = 0;
    const started = Promise.withResolvers<void>();
    const reply = Promise.withResolvers<void>();
    const tracker = linearTracker(
      { FACTORY_CLAUDE_PROGRAM: "claude", FACTORY_LINEAR_PLUGIN: plugin },
      async ({ calls, signal }) => {
        if (!calls || !signal) expect.unreachable("The lookup needs a quota queue and a deadline");
        await calls.schedule(Date.now, signal, async () => {
          lookups++;
          started.resolve();
          await reply.promise;
        });
        return {
          ok: true,
          organization: { id: "org", slug: "example" },
          connectorInstanceId: linearSettings.connectorInstanceId,
          teams: [website, { id: "team-docs", key: "DOC", name: "Docs" }],
          complete: true,
        };
      },
    );
    const quota = {
      async read() {
        quotaReads++;
        return { limit: 0, outage: 0 };
      },
      async reject() {},
    };
    const first = tracker.connect(quota);
    const second = tracker.connect(quota);
    const describeProjectTeams = projectTeamNames();
    const describe = (open: typeof first, id: string, connection = linearSettings) =>
      describeProjectTeams(
        [tracker],
        connection,
        [id],
        async () => true,
        () => open.readTeams,
      );
    const reads = Promise.all([describe(first, website.id), describe(second, "team-docs")]);
    expect(await Promise.race([reads, Bun.sleep(500).then(() => "still waiting")])).toEqual([
      [{ id: website.id }],
      [{ id: "team-docs" }],
    ]);
    await started.promise;
    expect(await describe(second, website.id)).toEqual([{ id: website.id }]);
    reply.resolve();
    expect(await namedTeams(() => describe(second, website.id))).toEqual([{ id: website.id, name: website.name }]);
    expect(await describe(second, "team-docs")).toEqual([{ id: "team-docs", name: "Docs" }]);
    expect(
      await describe(second, website.id, {
        ...linearSettings,
        connectorInstanceId: "linear:agent:other:elsewhere",
      }),
    ).toEqual([{ id: website.id }]);
    expect(lookups).toBe(1);
    expect(quotaReads).toBe(1);
  } finally {
    await rm(plugin, { recursive: true, force: true });
  }
});

it("shows a slow own tracker's team name on a later read", async () => {
  const replied = Promise.withResolvers<void>();
  const tracker: TrackerEntry = {
    ...entry(own, "Vikunja", undefined),
    async readTeams() {
      await Bun.sleep(5500);
      replied.resolve();
      return [own.team];
    },
  };
  const read = projectTeamNames();
  const list = () => read([tracker], own.settings, own.settings.allowedTeamIds, async () => true);

  expect(await Promise.race([list(), Bun.sleep(500).then(() => "still waiting")])).toEqual([{ id: own.team.id }]);
  await replied.promise;
  expect(await namedTeams(list)).toEqual([{ id: own.team.id, name: own.team.name }]);
});

it("loads saved names on the first read after restart and keeps them when refresh fails", async () => {
  const data = await mkdtemp(join(await realpath(tmpdir()), "factory-team-names-"));
  const clean = async () => true;
  const ids = own.settings.allowedTeamIds;
  let time = Date.now();
  const clock = () => time;
  const named = [{ id: own.team.id, name: own.team.name }];
  const online = entry(own, "Vikunja", async () => own);
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  let lookups = 0;
  try {
    const read = projectTeamNames(data, undefined, clock);
    expect(await namedTeams(() => read([online], own.settings, ids, clean))).toEqual(named);

    const restarted = projectTeamNames(data, undefined, clock);
    const offline = entry(own, "Vikunja", async () => {
      lookups++;
      started.resolve();
      await finish.promise;
      throw new Error("Tracker unavailable");
    });
    const list = () => restarted([offline], own.settings, ids, clean);
    expect(await list()).toEqual(named);
    await Bun.sleep(0);
    expect(lookups).toBe(0);

    time += 60 * 60 * 1000;
    const stale = Promise.all([list(), list()]);
    expect(await Promise.race([stale, Bun.sleep(500).then(() => "still waiting")])).toEqual([named, named]);
    await started.promise;
    expect(lookups).toBe(1);
    finish.resolve();
    await Bun.sleep(0);
    expect(await list()).toEqual(named);
    const afterFailure = projectTeamNames(data, AbortSignal.abort(), clock);
    expect(await afterFailure([offline], own.settings, ids, clean)).toEqual(named);
    expect(lookups).toBe(1);
  } finally {
    finish.resolve();
    await rm(data, { recursive: true, force: true });
  }
});

it("round-trips listed teams and adds another by name", async () => {
  const folder = await mkdtemp(join(await realpath(tmpdir()), "factory-team-settings-"));
  try {
    const logins = deviceLogins(folder, fileSecretStore);
    const token = (await logins.create("desk"))();
    const login = await logins.clientAuth(token).authenticate();
    if (!login.ok) expect.unreachable();
    const env = { FACTORY_TOKEN: token, FACTORY_LOGIN_ROOT: folder };
    const projectId = crypto.randomUUID();
    const defaults = machineDefaults({ image: "none", dataRoot: "/" }, await loadPacks());
    const source = newProjectFile(
      {
        projectId,
        codeHost: {
          connector: "connector-github",
          connectorInstanceId: "github:gh:github.com:octo",
          externalRepoId: "octo:docs",
          baseRef: "main",
        },
        tracker: own.settings,
      },
      defaults,
    );
    const extra = { id: "project-2", key: "OPS", name: "Operations" };
    const tracker = entry(own, "Vikunja", async (query) => {
      const team = [own.team, extra].find(({ id, name }) => id === query || name === query);
      return team ? { ok: true, team, settings: { ...own.settings, allowedTeamIds: [team.id] } } : miss;
    });
    const read = projectTeamNames();
    const describe = (ids: readonly string[]) => read([tracker], own.settings, ids, async () => true);
    const current = await namedTeams(() => describe(own.settings.allowedTeamIds));
    expect(current).toEqual([{ id: own.team.id, name: own.team.name }]);
    const identity = {
      instanceId: login.value.actor.instanceId,
      principalScopeId: login.value.principalScopeId,
      requestId: crypto.randomUUID(),
    };
    const paths = requestPaths(folder, requestKey(identity));
    await writeFile(
      paths.request,
      JSON.stringify({
        ...identity,
        name: "docs",
        since: new Date().toISOString(),
        change: { projectId, teams: current, linearTeams: [extra.name] },
      }),
      { mode: 0o600 },
    );
    await writeFile(paths.earlier, source, { mode: 0o600 });
    await editProject([paths.request], env, (path) => readFile(path, "utf8"), { trackers: [tracker] });
    const edited = parseProjectFileWithLaunch(await readFile(paths.draft, "utf8"), defaults);
    if (!edited.ok) expect.unreachable();
    expect(await namedTeams(() => describe(edited.value.project.allowedTeamIds))).toEqual([
      ...current,
      { id: extra.id, name: extra.name },
    ]);
    const offline = [
      entry(own, "Vikunja", async () => {
        throw new Error("Tracker unavailable");
      }),
    ];
    const idsOnly = await projectTeamNames()(
      offline,
      own.settings,
      edited.value.project.allowedTeamIds,
      async () => true,
    );
    expect(idsOnly).toEqual([{ id: own.team.id }, { id: extra.id }]);

    // The file still names just the original team, while the list reflects the two installed teams.
    const retry = { ...identity, requestId: crypto.randomUUID() };
    const next = requestPaths(folder, requestKey(retry));
    await writeFile(
      next.request,
      JSON.stringify({
        ...retry,
        name: "docs",
        since: new Date().toISOString(),
        change: { projectId, teams: idsOnly },
      }),
      { mode: 0o600 },
    );
    await writeFile(next.earlier, source, { mode: 0o600 });
    await editProject([next.request], env, (path) => readFile(path, "utf8"), { trackers: offline });
    expect(JSON.parse(await readFile(next.found, "utf8"))).toEqual({ ok: true });
    const retained = parseProjectFileWithLaunch(await readFile(next.draft, "utf8"), defaults);
    expect(retained.ok && retained.value.project.allowedTeamIds).toEqual([own.team.id, extra.id]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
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
    const discover = modelDiscovery(env, async ({ unavailable }) => {
      unavailable?.("codex", "not_signed_in", [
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
      unavailable?.("agy", "not_signed_in");
      return [
        {
          id: "claude",
          title: "Claude",
          program: "stand-in",
          models: [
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
      ];
    });
    const choices = await readProjectModelChoices(env, discover)(text, projectId);
    expect(choices).toHaveProperty(
      "legacyNotice",
      "The model and effort in the project file have no effect while the machine pool is in use.",
    );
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
    const edit = async (change: Partial<ProjectSettingsChange>, earlier = text) => {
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
      await writeFile(paths.earlier, earlier, { mode: 0o600 });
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
    const previous = await edit({ model: "claude-fast", effort: "low" });
    const parsedEarlier = parseProjectFileWithLaunch(await readFile(previous.draft, "utf8"), defaults);
    if (!parsedEarlier.ok) expect.unreachable();
    const automaticPool = {
      writer: { provider: "claude", model: "claude-latest", effort: "medium", modelClass: "coding" },
    };
    const running = withModels(parsedEarlier.value.project, automaticPool);
    expect(running.profiles).toEqual(automaticPool);
    const listed = await readProjectModelChoices(env, discover)(await readFile(previous.draft, "utf8"), projectId, {
      "project.bindings.{role}": running.bindings,
      "user.model_profiles.{id}": { ...parsedEarlier.value.project.profiles, ...running.profiles },
    });
    expect(listed?.legacyNotice).toMatch(/have no effect/);
    expect(listed?.models.find(({ id }) => id === "claude-fast")?.ineligible).toMatch(/outside/);
    const undiscovered = await readProjectModelChoices(env, discover)(
      text.replace("claude-latest", "claude-saved"),
      projectId,
    );
    expect(undiscovered?.models.find(({ id }) => id === "claude-saved")?.unavailable).toBe(
      "The provider's discovery did not list this model.",
    );
    const pinned = await readProjectModelChoices(env, discover)(text, projectId, {
      "project.bindings.{role}": { lead: { chain: ["writer"] } },
      "user.model_profiles.{id}": { writer: { ...automaticPool.writer, model: "claude-older" } },
    });
    const installed = pinned?.models.find(({ id }) => id === "claude-older");
    expect(installed).toMatchObject({
      efforts: ["medium"],
      selectedEffort: "medium",
      discoveryNotice: "The provider's discovery did not list this model.",
    });
    expect(installed?.unavailable).toBeUndefined();
    expect(installed?.ineligible).toBeUndefined();
    expect(pinned?.models.find(({ id }) => id === "claude-latest")?.ineligible).toMatch(/outside/);
    const selection = [{ provider: "claude", model: "claude-latest", effort: "high" }];
    const chosen = await edit({ modelSelection: selection }, automatic);
    const chosenText = await readFile(chosen.draft, "utf8");
    const chosenFile = parseProjectFileWithLaunch(chosenText, defaults);
    if (!chosenFile.ok) expect.unreachable(JSON.stringify(chosenFile));
    for (const role of ["lead", "validator", "researcher"]) {
      const chain = chosenFile.value.project.bindings[role]?.chain ?? [];
      expect(chain.map((id) => chosenFile.value.project.profiles[id])).toEqual([
        expect.objectContaining(selection[0] ?? {}),
      ]);
    }
    const selected = await readProjectModelChoices(env, discover)(chosenText, projectId);
    expect(selected?.models.find(({ id }) => id === "claude-latest")?.selectedEffort).toBe("high");
    expect(selected?.models.find(({ id }) => id === "claude-fast")?.ineligible).toMatch(/outside/);
    const reset = await edit({ modelSelection: null }, chosenText);
    expect(await readFile(reset.draft, "utf8")).toEqual(automatic);
    const incomplete = await edit(
      {
        modelSelection: [{ provider: "claude", model: "claude-fast", effort: "low" }],
      },
      automatic,
    );
    expect(JSON.parse(await readFile(incomplete.found, "utf8"))).toEqual({
      ok: false,
      code: "model_choice_unavailable",
      missingRoles: ["lead", "validator", "researcher"],
    });
    await expect(readFile(incomplete.draft, "utf8")).rejects.toMatchObject({ code: "ENOENT" });

    for (const change of [
      { modelSelection: [{ provider: "codex", model: "gpt-6-sol", effort: "high" }] },
      { modelSelection: [{ provider: "claude", model: "claude-extra", effort: "high" }] },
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
