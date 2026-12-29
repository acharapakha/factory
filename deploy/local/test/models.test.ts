import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readLocal } from "../factory.ts";
import { refreshModels } from "../models.ts";
import { cleanHomes, PROJECT, recoveryHome } from "./home.ts";
import { runLaunch } from "./launch-machine.ts";

describe("models", () => {
  afterEach(cleanHomes);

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
