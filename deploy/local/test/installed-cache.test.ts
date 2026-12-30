import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeBuild } from "../build.ts";
import { plan, prerequisites } from "../factory.ts";
import { cleanHomes } from "./home.ts";
import { startMachine } from "./start-machine.ts";

const scan = "packages/platform/scan";
describe("installed cache", () => {
  afterEach(cleanHomes);

  for (const installed of [true, false]) {
    it(`the scanner cache for ${installed ? "an installed release" : "a checkout"} reaches the programs`, async () => {
      const { at, root, env, system } = startMachine();
      if (installed) writeBuild(root, "a".repeat(40));
      else mkdirSync(join(root, ".git"));

      const caller = { ...env, PLATFORM_SCAN_CACHE: join(at.home, "caller-cache") };
      const { machine, projects, stack, commit } = await prerequisites(at, caller, "start", undefined, system);
      const project = projects[0];
      if (!project) expect.unreachable();
      const programs = plan(at, stack, { ...machine, project }, caller, {
        stackRuns: false,
        token: "test",
        boardToken: "test",
      });

      // Why: Only a checkout can ask Git for a newer main. Both must identify the running commit.
      const api = programs.find((program) => program.name === "API")?.env;
      expect(api?.FACTORY_RUNNING_COMMIT).toBe(commit);
      expect(api?.FACTORY_CHECKOUT).toBe(installed ? undefined : root);
      const localCache = join(root, scan, ".cache");
      const privateCache = join(at.home, "scan-cache");
      const binary = join(installed ? privateCache : localCache, "gitleaks");
      if (!existsSync(binary)) expect.unreachable(`expected the stand-in scanner at ${binary}`);
      if ((statSync(dirname(binary)).mode & 0o777) !== 0o700) expect.unreachable();
      expect(existsSync(installed ? localCache : privateCache)).toBe(false);
      expect(existsSync(caller.PLATFORM_SCAN_CACHE)).toBe(false);
      const scanners = programs.flatMap(({ env }) => (env?.FACTORY_SCANNER ? [env.FACTORY_SCANNER] : []));
      if (!(scanners.length > 0)) expect.unreachable();
      for (const scanner of scanners) if (scanner !== binary) expect.unreachable();
    });
  }
});
