import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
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
  test(`the scanner cache for ${installed ? "an installed release" : "a checkout"} reaches the programs`, async (t) => {
    const { at, root, env, put } = recoveryHome(t, compose);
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
    assert.ok(project);
    const programs = launcher.plan(at, stack, { ...machine, project }, caller, {
      stackRuns: false,
      token: "test",
      boardToken: "test",
    });

    const localCache = join(root, scan, ".cache");
    const privateCache = join(at.home, "scan-cache");
    const binary = join(installed ? privateCache : localCache, "gitleaks");
    assert.ok(existsSync(binary), `expected the stand-in scanner at ${binary}`);
    assert.equal(statSync(dirname(binary)).mode & 0o777, 0o700);
    assert.equal(existsSync(installed ? localCache : privateCache), false);
    assert.equal(existsSync(caller.PLATFORM_SCAN_CACHE), false);
    const scanners = programs.flatMap(({ env }) => (env?.FACTORY_SCANNER ? [env.FACTORY_SCANNER] : []));
    assert.ok(scanners.length > 0);
    for (const scanner of scanners) assert.equal(scanner, binary);
  });
}
