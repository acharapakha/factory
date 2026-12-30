import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { findModels, PROVIDERS } from "../../../packages/connectors/providers/src/index.ts";
import { parseWorkerProfiles, withModels } from "../../../packages/features/projects/src/api/index.ts";
import { filesDigest } from "../../../packages/platform/own/src/store.ts";
import { readLocal } from "../factory.ts";
import { refreshModels, withMachineModels } from "../models.ts";
import { cleanHomes, PROJECT, recoveryHome } from "./home.ts";
import { runLaunch } from "./launch-machine.ts";

describe("models", () => {
  afterEach(cleanHomes);

  // Why: only an accepted and loadable own provider can add models after the shipped providers.
  it("adds accepted own models and reports each refusal", async () => {
    const { at } = recoveryHome();
    const root = join(at.home, "own");
    const approval: string[] = [];
    function connector(name: string, source: string, accepted = true) {
      const folder = join(root, "connectors", name);
      mkdirSync(folder, { recursive: true });
      const files = [
        { path: "connector.yaml", bytes: Buffer.from("kind: worker-runtime\n"), executable: false },
        { path: "index.ts", bytes: Buffer.from(source), executable: false },
      ];
      for (const { path, bytes } of files) writeFileSync(join(folder, path), bytes);
      if (accepted) approval.push(`${name}: ${filesDigest(files)}`);
    }
    const source = `export const connector = {
      id: "local-agent", title: "Local agent", install: "Install it.", signIn: "Sign in.",
      find(env) {
        if (env.FACTORY_TOKEN) throw new Error("another login reached the provider");
        return "/bin/local-agent";
      },
      async models() {
        return [{
          model: "local-model", effort: "medium", tier: "strong", strengths: ["coding"],
          description: "Local model", beyondPlan: false,
        }];
      },
      async quota() { return { variant: "unavailable" }; },
      open() {},
    };`;
    const throws = 'throw new Error("private diagnostic");';
    connector("local-agent", source);
    connector("waiting", throws, false);
    connector("broken", throws);
    connector("codex", throws);
    connector("mismatch", source);
    connector(
      "empty",
      source
        .replace("local-agent", "empty")
        .replace("async models()", "async unused()")
        .replace("async quota()", "async models() { return []; }, async quota()"),
    );
    writeFileSync(join(root, "accepted.yaml"), approval.join("\n"));

    const lines: string[] = [];
    const models = await refreshModels(
      at.home,
      [],
      {
        env: { FACTORY_TOKEN: "private" },
        signal: new AbortController().signal,
        find: (input) => {
          expect(input.providers?.map(({ id }) => id)).toEqual([
            ...PROVIDERS.map(({ id }) => id),
            "empty",
            "local-agent",
          ]);
          return findModels({ ...input, providers: input.providers?.slice(PROVIDERS.length) ?? [] });
        },
      },
      (line) => lines.push(line),
    );
    expect(models.latest).toBeDefined();
    expect(parseWorkerProfiles(JSON.stringify(models.latest))).toEqual(models.latest);
    expect(Object.values(models.latest ?? {}).map(({ provider }) => provider)).toEqual([
      "local-agent",
      "local-agent",
      "local-agent",
    ]);
    expect(lines).toEqual(
      expect.arrayContaining([
        "Own connector waiting is waiting for acceptance until you run factory.ts own accept waiting.",
        "Own connector broken could not be loaded.",
        "Own connector codex uses the name of a built-in connector.",
        "Own connector mismatch must use its folder name as its id.",
        "Local agent takes no work: it offers no model that the factory knows.",
      ]),
    );
    expect(lines.join("\n")).not.toContain("private diagnostic");
  });

  it("gives a restricted project writing and review profiles from its chosen provider", async () => {
    const { at, env } = recoveryHome();
    const [original] = (await readLocal(at, env)).projects;
    if (!original) expect.unreachable();
    const source = readFileSync(original.file, "utf8").replace(/^(provider|profileId|model|effort): .*\n/gm, "");
    writeFileSync(original.file, `${source}\nproviders: [codex]\n`);
    const [restricted] = (await readLocal(at, env)).projects;
    if (!restricted) expect.unreachable();
    const profiles = parseWorkerProfiles(
      JSON.stringify({
        writer: { provider: "codex", model: "gpt-test", effort: "medium", modelClass: "coding" },
        reviewer: { provider: "codex", model: "gpt-test", effort: "medium", modelClass: "review" },
        other: { provider: "claude", model: "claude-test", effort: "medium", modelClass: "coding" },
      }),
    );
    if (!profiles) expect.unreachable();
    const [chosen, all] = withMachineModels(at.home, [restricted, original], { latest: profiles, kept: {} });
    expect(Object.keys(chosen?.profiles ?? {})).toEqual(["writer", "reviewer"]);
    expect(all?.profiles).toEqual(profiles);
    expect(withModels(restricted.project, profiles).bindings).toMatchObject({
      lead: { chain: ["writer"] },
      validator: { chain: ["reviewer"] },
    });
  });

  // The models of this machine must reach setup and the runner alike, or a ticket would name a profile that nobody serves.
  it("a full start gives every role the installed models, except under an open ticket", async () => {
    const fixture = recoveryHome();
    const { at, env } = fixture;
    const file = join(at.home, "project.yaml");
    const original = readFileSync(file, "utf8");
    let version = "";
    let openWork = false;
    const refresh: NonNullable<Parameters<typeof runLaunch>[2]>["refresh"] = (open) =>
      refreshModels(
        at.home,
        open,
        {
          env,
          signal: new AbortController().signal,
          find: async () =>
            version
              ? [
                  {
                    id: "codex",
                    title: "Codex",
                    program: "/codex",
                    models: [
                      {
                        model: `gpt-${version}-sol`,
                        effort: "medium",
                        tier: "strong",
                        strengths: ["coding", "review"],
                        description: "sol",
                        beyondPlan: false,
                      },
                      {
                        model: `gpt-${version}-astra`,
                        effort: "medium",
                        tier: "strong",
                        strengths: ["research"],
                        description: "astra",
                        beyondPlan: false,
                      },
                    ],
                  },
                ]
              : [],
        },
        () => {},
      );
    const run = async (resume = false, setupFails = false) =>
      runLaunch(fixture, (await readLocal(at, env)).projects, {
        resume,
        setupFails,
        refresh,
        before: new Map([[PROJECT, { lifecycle: "active", openWork }]]),
      });
    const setupModels = (result: Awaited<ReturnType<typeof run>>) =>
      result.calls.find(({ name }) => name === "project setup")?.env?.FACTORY_MODELS;
    const start = async (resume = false) => {
      const result = await run(resume);
      expect(result.failure).toBeUndefined();
      expect(result.ready, result.text).toBe(true);
      const readiness: { ready: string[] } = JSON.parse(readFileSync(join(at.home, "readiness.json"), "utf8"));
      expect(readiness.ready).toStrictEqual([PROJECT]);
      const raw = result.calls.find(({ name }) => name === "runner")?.env?.FACTORY_PROFILES;
      if (!raw) expect.unreachable(result.text);
      const profiles: Record<string, { model: string; modelClass: string }> = JSON.parse(raw);
      const given = setupModels(result);
      if (!resume && given) expect(JSON.parse(given)).toStrictEqual(profiles);
      return Object.values(profiles)
        .map(({ model, modelClass }) => `${modelClass} ${model}`)
        .sort();
    };
    const now = (release: string) =>
      ["coding", "research", "review"].map((kind) => `${kind} gpt-${release}-${kind === "research" ? "astra" : "sol"}`);

    const own = await start();
    expect(own).toHaveLength(1);
    expect(existsSync(join(at.home, "models.json"))).toBe(false);

    version = "6.1";
    openWork = true;
    expect(await start()).toStrictEqual(own);
    openWork = false;
    expect(await start()).toStrictEqual(now("6.1"));

    version = "6.2";
    openWork = true;
    expect(await start()).toStrictEqual(now("6.1"));
    openWork = false;
    const failed = await run(false, true);
    expect(failed.text).toMatch(/gpt-6\.2-sol/);
    expect(failed.ready).toBe(false);
    expect(failed.failure).toBeInstanceOf(Error);
    expect(await start(true)).toStrictEqual(now("6.1"));
    expect(await start()).toStrictEqual(now("6.2"));
    version = "";
    expect(await start()).toStrictEqual(now("6.2"));
    expect(readFileSync(file, "utf8")).toBe(original);

    const chosen = original.replace("settings:\n", "settings:\n  project.bindings.{role}: {lead: {chain: [main]}}\n");
    writeFileSync(file, chosen);
    expect(await start()).toStrictEqual(own);

    const none = original.replace(/^(provider|profileId|model|effort): .*\n/gm, "");
    expect(none).not.toBe(original);
    writeFileSync(file, none);
    version = "6.3";
    expect(await start()).toStrictEqual(now("6.3"));
    expect(setupModels(await run())).toBeTruthy();

    writeFileSync(join(at.home, "models.json"), "{}");
    await expect(run()).rejects.toThrow(/models\.json can't be read\. Remove it/);
  });
});
