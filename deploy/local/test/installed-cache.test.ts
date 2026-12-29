import { expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { writeBuild } from "../build.ts";
import { recoveryHome } from "./home.ts";

const scan = "packages/platform/scan";
const compose = JSON.stringify({
  volumes: { "postgres-data": { name: "test-postgres" } },
  services: {
    postgres: { environment: { POSTGRES_DB: "factory" }, ports: [{ published: 5432 }] },
    temporal: { ports: [{ published: 7233 }] },
    "postgres-bootstrap": { environment: {} },
  },
});

for (const installed of [true, false]) {
  test(`the scanner cache for ${installed ? "an installed release" : "a checkout"} reaches the programs`, async () => {
    const { at, root, env, put } = recoveryHome(compose);
    const fetcher = join(scan, "scripts/fetch-gitleaks.ts");
    put(
      fetcher,
      `import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const cache = process.env.PLATFORM_SCAN_CACHE ?? join(import.meta.dirname, "../.cache");
mkdirSync(cache, { recursive: true, mode: 0o700 });
const binary = join(cache, "gitleaks");
writeFileSync(binary, "stand-in", { mode: 0o700 });
console.log(binary);`,
    );
    if (installed) {
      // The Compose stand-in normally records calls beside the launcher.
      put("bin/docker", readFileSync(join(root, "bin/docker"), "utf8").replace('echo "$*" >> calls\n', ""));
      writeBuild(root, "a".repeat(40));
    } else mkdirSync(join(root, ".git"));

    const launcher: typeof import("../factory.ts") = await import(
      pathToFileURL(join(root, "deploy/local/factory.ts")).href
    );
    const caller = { ...env, PLATFORM_SCAN_CACHE: join(at.home, "caller-cache") };
    const { machine, projects, stack } = await launcher.prerequisites(at, caller, "start");
    const project = projects[0];
    if (!project) expect.unreachable();
    const programs = launcher.plan(at, stack, { ...machine, project }, caller, {
      stackRuns: false,
      token: "test",
      boardToken: "test",
    });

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
