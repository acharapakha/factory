import { describe, expect, it } from "bun:test";
import { cpSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { linkWorkspace } from "@acharapakha/factory-tooling/boundaries";
import { boundaries } from "./gate.ts";

const PACKAGE = join(import.meta.dirname, "..");
const FIXTURES = join(PACKAGE, "fixtures");

/** The clean tree plus an optional fixture overlay, linked as pnpm install would. */
async function withTree(overlay: string | undefined, body: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "boundaries-c3-"));
  try {
    cpSync(join(FIXTURES, "clean"), dir, { recursive: true });
    if (overlay !== undefined) cpSync(join(FIXTURES, overlay, "tree"), dir, { recursive: true });
    linkWorkspace(dir);
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("imports", () => {
  it("the own connector loader may import only the approved entry by a computed path", async () => {
    await withTree(undefined, async (dir) => {
      const own = join(dir, "packages/platform/own");
      mkdirSync(join(own, "src"), { recursive: true });
      writeFileSync(
        join(own, "CHARTER.md"),
        "---\nkind: platform\nname: own\npurpose: Load own connectors.\nimports: []\n---\n\n# Own connectors\n",
      );
      const file = join(own, "src/connectors.ts");
      const entry = '(copy: string) => import(pathToFileURL(join(copy, "index.ts")).href)';
      const loader = [
        'import { join } from "node:path";',
        'import { pathToFileURL } from "node:url";',
        `export const load = ${entry};`,
      ].join("\n");
      writeFileSync(file, loader);
      const check = () => boundaries("check", "--only", "C3", "--root", dir);
      const allowed = await check();
      expect(allowed.status, allowed.stdout).toBe(0);
      for (const extra of ["export const other = (path: string) => import(path);", `export const other = ${entry};`]) {
        writeFileSync(file, `${loader}\n${extra}\n`);
        const refused = await check();
        expect(refused.status, refused.stdout).toBe(1);
        expect(refused.stdout).toMatch(
          /C3 entry-points-only packages\/platform\/own\/src\/connectors\.ts: imports a computed specifier/,
        );
      }
    });
  });

  // Why: the finding line is what a developer reads in CI: the importing file, what it
  // imports, and how to fix it, one line per import.
  it("a C3 finding names the importing file, the imported module and the fix", async () => {
    await withTree("fx-domain-to-domain", async (dir) => {
      const run = await boundaries("check", "--only", "C3", "--root", dir);
      expect(run.status).toBe(1);
      expect(run.stdout).toBe(
        [
          "C3 no-domain-to-domain packages/domain/beta/src/index.ts: imports packages/domain/alpha/src/index.ts. A domain never imports another domain, type-only included. Compose them in a feature",
          "boundaries failed: C3 failed",
          "",
        ].join("\n"),
      );
    });
  });

  // Why: a cruise that sees no modules proves nothing; it must fail the gate, never pass it.
  it("C3 is unavailable when there is no source to cruise", async () => {
    await withTree(undefined, async (dir) => {
      for (const folder of globSync("{packages,apps}/**/{src,tests}", { cwd: dir }))
        rmSync(join(dir, folder), { recursive: true, force: true });
      const run = await boundaries("check", "--only", "C3", "--root", dir);
      expect(run.status).toBe(1);
      expect(run.stdout).toMatch(/^C3 unavailable: dependency-cruiser cruised 0 modules$/m);
    });
  });

  // A client can format an answer without gaining access to server entries in the same package.
  it("a client may import the contracts SDK and words but not digests", async () => {
    await withTree("fx-client-to-core", async (dir) => {
      const contracts = join(dir, "packages/contracts");
      const manifest = join(contracts, "package.json");
      const entries: Record<string, string> = { "./kernel": "./kernel/src/index.ts" };
      for (const name of ["sdk", "words", "digest"]) {
        entries[`./${name}`] = `./${name}.ts`;
        writeFileSync(join(contracts, `${name}.ts`), "export {};\n");
      }
      writeFileSync(manifest, JSON.stringify({ name: "@fixture/contracts", exports: entries }));
      const run = async (...names: string[]) => {
        const imports = names.map((name) => `import "@fixture/contracts/${name}";`);
        writeFileSync(join(dir, "apps/cli/src/main.ts"), imports.join("\n"));
        return await boundaries("check", "--only", "C3", "--root", dir);
      };
      const allowed = await run("sdk", "words");
      expect(allowed.status, allowed.stdout).toBe(0);
      const refused = await run("digest");
      expect(refused.status).toBe(1);
      expect(refused.stdout).toMatch(/client-contracts-only .*digest\.ts/);
    });
  });

  it("a client may import a testkit only from test-only code", async () => {
    await withTree("fx-client-to-core", async (dir) => {
      const cli = join(dir, "apps/cli");
      const manifest = join(cli, "package.json");
      writeFileSync(
        manifest,
        JSON.stringify({
          ...JSON.parse(readFileSync(manifest, "utf8")),
          devDependencies: { "@fixture/testkit": "workspace:*" },
        }),
      );
      linkWorkspace(dir);
      mkdirSync(join(cli, "tests"));
      writeFileSync(join(cli, "tests/helper.ts"), 'import "@fixture/testkit";\n');
      const main = join(cli, "src/main.ts");
      writeFileSync(main, "export {};\n");
      const check = () => boundaries("check", "--only", "C3", "--root", dir);
      const allowed = await check();
      expect(allowed.status, allowed.stdout).toBe(0);
      writeFileSync(main, 'import "../tests/helper.ts";\n');
      const refused = await check();
      expect(refused.status).toBe(1);
      expect(refused.stdout).toMatch(/client-contracts-only apps\/cli\/tests\/helper.ts/);
    });
  });

  // Why: the workflow zone's contracts allowance is exact: `.` type-only and `./temporal` at
  // run time pass, so a workflow can use declared names without reaching validators or digests.
  it("a workflow may import contracts types from . and names from ./temporal", async () => {
    await withTree("fx-workflow-contracts-digest", async (dir) => {
      writeFileSync(
        join(dir, "packages/features/pipeline/src/workflows/index.ts"),
        [
          'import type { Shape } from "@fixture/contracts";',
          'import { activityName } from "@fixture/contracts/temporal";',
          "",
          "export const step = (shape: Shape): string => activityName + shape.id;",
          "",
        ].join("\n"),
      );
      const run = await boundaries("check", "--only", "C3", "--root", dir);
      expect(run.stdout).toBe("boundaries passed: C3 passed (15 units)\n");
      expect(run.status).toBe(0);
    });
  });

  it("a client may import the HTTP operation metadata when its charter names the entry", async () => {
    await withTree("fx-client-to-core", async (dir) => {
      const contracts = join(dir, "packages/contracts");
      const manifest = join(contracts, "package.json");
      const pkg = JSON.parse(readFileSync(manifest, "utf8")) as { exports: Record<string, string> };
      pkg.exports["./operations"] = "./src/operations.ts";
      writeFileSync(manifest, JSON.stringify(pkg));
      mkdirSync(join(contracts, "src"));
      writeFileSync(join(contracts, "src/operations.ts"), "export const operations = [];\n");
      const cli = join(dir, "apps/cli");
      writeFileSync(join(cli, "src/main.ts"), 'export { operations } from "@fixture/contracts/operations";\n');
      const check = () => boundaries("check", "--only", "C3", "--root", dir);
      const denied = await check();
      expect(denied.status).toBe(1);
      expect(denied.stdout).toMatch(/C3 client-contracts-only apps\/cli\/src\/main.ts/);

      const charter = join(cli, "CHARTER.md");
      writeFileSync(charter, readFileSync(charter, "utf8").replace("[kernel]", "[contracts/operations]"));
      const allowed = await check();
      expect(allowed.status, allowed.stdout).toBe(0);
    });
  });

  // Why: a package folder of its own inside a unit (here a symlink, as a stray install or a
  // hand-made link would leave) must not become a back door past another unit's exports:
  // a cross-unit import counts only by the target's package name, to one of its entry files.
  it("a unit-local node_modules link into another unit is not a way past its entry points", async () => {
    await withTree(undefined, async (dir) => {
      const modules = join(dir, "packages/features/node_modules");
      symlinkSync("../../platform-db/src", join(modules, "shortcut"), "dir");
      writeFileSync(
        join(dir, "packages/features/pipeline/src/api/index.ts"),
        'import { db } from "shortcut/index.ts";\n\nexport const api = db;\n',
      );
      const run = await boundaries("check", "--only", "C3", "--root", dir);
      expect(run.stdout).toMatch(
        /^C3 entry-points-only packages\/features\/pipeline\/src\/api\/index\.ts: imports packages\/platform-db\/src\/index\.ts as "shortcut\/index\.ts"\. /m,
      );
      expect(run.status).toBe(1);
    });
  });

  // Why: what the root package lists resolves in every package. pnpm finds no circle in an import that no package.json
  // names, and the package breaks where the root lists something else.
  it("a package that only the root lists is not declared, tests included", async () => {
    await withTree(undefined, async (dir) => {
      const scope = join(dir, "node_modules/@fixture");
      mkdirSync(scope, { recursive: true });
      symlinkSync("../../packages/testkit", join(scope, "testkit"), "dir");
      const tests = join(dir, "packages/platform/clock/tests");
      mkdirSync(tests);
      writeFileSync(join(tests, "clock.ts"), 'import type {} from "@fixture/testkit";\n');
      const check = () => boundaries("check", "--only", "C3", "--root", dir);
      const refused = await check();
      expect(refused.status).toBe(1);
      expect(refused.stdout).toBe(
        [
          "C3 undeclared-import packages/platform/clock/tests/clock.ts: imports @fixture/testkit, which packages/platform/package.json does not list. Add it there, or move the code",
          "boundaries failed: C3 failed",
          "",
        ].join("\n"),
      );
      const manifest = join(dir, "packages/platform/package.json");
      const text = readFileSync(manifest, "utf8");
      writeFileSync(
        manifest,
        text.replace('"devDependencies": {', '"devDependencies": { "@fixture/testkit": "workspace:*",'),
      );
      expect((await check()).status).toBe(0);
    });
  });

  // Why: `import("./a.ts").A` in a type position is erased like `import type`; a cycle that
  // needs it is no cycle at run time, so no-circular must not report it.
  it("a type-position import() does not close a runtime cycle", async () => {
    await withTree(undefined, async (dir) => {
      const src = join(dir, "packages/domain/alpha/src");
      writeFileSync(
        join(src, "a.ts"),
        'import { b } from "./b.ts";\n\nexport type A = { readonly n: number };\nexport const a = b;\n',
      );
      writeFileSync(join(src, "b.ts"), 'export type B = import("./a.ts").A;\nexport const b = 1;\n');
      const run = await boundaries("check", "--only", "C3", "--root", dir);
      expect(run.stdout).toBe("boundaries passed: C3 passed (15 units)\n");
      expect(run.status).toBe(0);
    });
  });

  // Why: a link under the package's own name is still a way past `exports` when it points
  // elsewhere: the subpath must be one the target exports, and the file the one it names.
  it("a same-name link to another unit's folder does not open subpaths its exports lack", async () => {
    await withTree(undefined, async (dir) => {
      const link = join(dir, "packages/features/node_modules/@fixture/platform-db");
      rmSync(link);
      symlinkSync("../../../platform-db/src", link, "dir");
      writeFileSync(
        join(dir, "packages/features/pipeline/src/api/index.ts"),
        'import { db } from "@fixture/platform-db/index.ts";\n\nexport const api = db;\n',
      );
      const run = await boundaries("check", "--only", "C3", "--root", dir);
      expect(run.stdout).toMatch(
        /^C3 entry-points-only packages\/features\/pipeline\/src\/api\/index\.ts: imports packages\/platform-db\/src\/index\.ts as "@fixture\/platform-db\/index\.ts"\. /m,
      );
      expect(run.status).toBe(1);
    });
  });

  // Why: generated validators carry schema fields named `require`; in a generated file such a
  // property is data and must not fail C3. Hand-written code gets no such allowance, since
  // `const loader = module; loader.require(x)` looks the same.
  it("a property named require is data in generated files only", async () => {
    await withTree(undefined, async (dir) => {
      const text =
        'export const schema = { require: ["a"] };\nexport const read = (data: { require?: string[] }): number => data.require?.length ?? 0;\n';
      mkdirSync(join(dir, "packages/domain/alpha/generated"));
      writeFileSync(join(dir, "packages/domain/alpha/generated/rules.ts"), text);
      const generated = await boundaries("check", "--only", "C3", "--root", dir);
      expect(generated.stdout).toBe("boundaries passed: C3 passed (15 units)\n");

      writeFileSync(join(dir, "packages/domain/alpha/src/rules.ts"), text);
      const written = await boundaries("check", "--only", "C3", "--root", dir);
      expect(written.stdout).toMatch(/^C3 entry-points-only packages\/domain\/alpha\/src\/rules\.ts: uses require, /m);
      expect(written.status).toBe(1);
    });
  });

  // Why: privilege follows the entry file through export aliases and re-exports. Only the
  // server binding that composes the capability may take it from platform-db.
  for (const [entry, app, forbidden, source] of [
    [
      "admin",
      "worker",
      "packages/features/pipeline/src/api/index.ts",
      'export { db as audit } from "@fixture/platform-db/alias";',
    ],
    ["migrate", "migrate", "apps/api/src/main.ts", 'void import("@fixture/platform-db/migrate");'],
    [
      "bindings",
      "api",
      "packages/features/pipeline/src/activities/index.ts",
      'import type { db } from "@fixture/platform-db/bindings";',
    ],
    ["admin", "worker", "apps/worker/src/bindings/db.ts", 'export * from "@fixture/platform-db/admin";'],
    ["migrate", "migrate", "apps/migrate/src/main.ts", 'export { db } from "@fixture/platform-db/migrate";'],
    [
      "bindings",
      "api",
      "apps/api/src/bindings/db.ts",
      'import { db } from "@fixture/platform-db/bindings"; export { db as pool };',
    ],
    ["admin", "worker", "packages/platform-db/src/index.ts", 'export * from "./admin.ts";'],
  ] as const) {
    it(`C3 confines platform-db/${entry} even from ${forbidden}`, async () => {
      await withTree(undefined, async (root) => {
        const db = join(root, "packages/platform-db");
        const target = `./src/${entry}.ts`;
        const exports = {
          ".": "./src/index.ts",
          [`./${entry}`]: target,
          "./alias": { types: target, default: "./src/index.ts" },
        };
        writeFileSync(join(db, "package.json"), JSON.stringify({ name: "@fixture/platform-db", exports }));
        writeFileSync(join(db, target), "export const db = 1;\n");
        for (const name of new Set([app, "api"])) {
          const dir = join(root, "apps", name);
          mkdirSync(join(dir, "src/bindings"), { recursive: true });
          writeFileSync(join(dir, "CHARTER.md"), `---\nkind: app\nname: ${name}\npurpose: Server fixture.\n---\n`);
          writeFileSync(
            join(dir, "package.json"),
            JSON.stringify({ name: `@fixture/${name}`, dependencies: { "@fixture/platform-db": "workspace:*" } }),
          );
        }
        linkWorkspace(root);
        writeFileSync(join(root, "apps", app, "src/bindings/db.ts"), `import "@fixture/platform-db/${entry}";\n`);
        const control = await boundaries("check", "--only", "C3", "--root", root);
        expect(control.status, control.stdout).toBe(0);
        writeFileSync(join(root, forbidden), source);
        const run = await boundaries("check", "--only", "C3", "--root", root);
        expect(run.stdout.startsWith(`C3 import-matrix ${forbidden}: `), run.stdout).toBeTruthy();
        expect(run.status).toBe(1);
      });
    });
  }

  // Why: a dependency alias or a helper under tests must not put a driver in production.
  it("C3 confines a driver re-export once production imports a test helper", async () => {
    await withTree("fx-domain-alias-import", async (root) => {
      const dir = join(root, "packages/domain/alpha");
      const charter = join(dir, "CHARTER.md");
      const external = 'external: [{ name: db, verdict: direct, reason: "declared, so only the matrix refuses it" }]';
      writeFileSync(charter, readFileSync(charter, "utf8").replace(/^kind: domain$/m, `$&\n${external}`));
      mkdirSync(join(dir, "tests"), { recursive: true });
      writeFileSync(join(dir, "tests/pool.ts"), 'export { Pool } from "db";\n');
      writeFileSync(join(dir, "src/index.ts"), "export {};\n");
      const control = await boundaries("check", "--only", "C3", "--root", root);
      expect(control.status, control.stdout).toBe(0);
      writeFileSync(join(dir, "src/index.ts"), 'export * from "../tests/pool.ts";\n');
      const run = await boundaries("check", "--only", "C3", "--root", root);
      expect(run.stdout).toMatch(/^C3 import-matrix packages\/domain\/alpha\/tests\/pool.ts: /m);
      expect(run.status).toBe(1);
    });
  });

  // Why: the ordinary activity zone may use the scoped store, never a raw pool.
  it("C3 rejects a direct pg import from an activity", async () => {
    await withTree("fx-host-shared-pg", async (root) => {
      const src = join(root, "packages/features/pipeline/src");
      writeFileSync(join(src, "shared/pool.ts"), "export const pool = 1;\n");
      writeFileSync(join(src, "activities/index.ts"), 'import "pg";\n');
      const run = await boundaries("check", "--only", "C3", "--root", root);
      expect(run.stdout).toMatch(/^C3 import-matrix packages\/features\/pipeline\/src\/activities\/index.ts: /m);
      expect(run.status).toBe(1);
    });
  });

  // Why: an inherited property must not hide a real alias in another dependency field.
  for (const [check, alias, file, rule] of [
    ["C3", "npm:pg@8", "activities", "import-matrix"],
    ["C5", "npm:@temporalio/workflow@1", "workflows", "sdk-outside-calls"],
  ] as const) {
    it(`${check} finds a constructor alias in devDependencies`, async () => {
      await withTree(undefined, async (root) => {
        const dir = join(root, "packages/features/pipeline");
        const manifest = join(root, "packages/features/package.json");
        const charter = join(dir, "CHARTER.md");
        const external =
          'external: [{ name: constructor, verdict: direct, reason: "declared, so only the zone rule refuses it" }, ';
        writeFileSync(charter, readFileSync(charter, "utf8").replace("external: [", external));
        writeFileSync(
          manifest,
          readFileSync(manifest, "utf8").replace(
            '"dependencies":',
            `"devDependencies": {"constructor": "${alias}"}, "dependencies":`,
          ),
        );
        linkWorkspace(root);
        writeFileSync(join(dir, "src", file, "index.ts"), 'export * from "constructor";\n');
        const run = await boundaries("check", "--only", check, "--root", root);
        expect(
          run.stdout.startsWith(`${check} ${rule} packages/features/pipeline/src/${file}/index.ts: `),
          run.stdout,
        ).toBeTruthy();
      });
    });
  }

  it("C3 treats a prototype key in a feature export map as an unknown zone", async () => {
    await withTree(undefined, async (root) => {
      const manifest = join(root, "packages/features/package.json");
      writeFileSync(
        manifest,
        readFileSync(manifest, "utf8").replace(
          '"exports": {',
          '"exports": {"./session/constructor": "./session/src/other.ts",',
        ),
      );
      const run = await boundaries("check", "--only", "C3", "--root", root);
      expect(run.stdout).toMatch(/exports ".*constructor" as .*outside any zone folder/);
    });
  });

  // Why: a nested or wildcard entry can expose the same capability through another name or a relative path.
  for (const [key, target, specifier] of [
    ["./admin/*", "./src/admin/*.ts", "@fixture/platform-db/admin/audit"],
    ["./bindings/audit", "./src/admin/audit.ts", "@fixture/platform-db/alias"],
    ["./*", "./src/*.ts", "./admin/audit.ts"],
  ] as const) {
    it(`C3 confines privileged targets of ${key} via ${specifier}`, async () => {
      await withTree(undefined, async (root) => {
        const db = join(root, "packages/platform-db");
        const exports = { ".": "./src/index.ts", [key]: target, "./alias": "./src/admin/audit.ts" };
        writeFileSync(join(db, "package.json"), JSON.stringify({ name: "@fixture/platform-db", exports }));
        mkdirSync(join(db, "src/admin"));
        writeFileSync(join(db, "src/admin/audit.ts"), "export const db = 1;\n");
        const file = specifier.startsWith(".")
          ? "packages/platform-db/src/index.ts"
          : "packages/features/pipeline/src/api/index.ts";
        writeFileSync(join(root, file), `export * from "${specifier}";\n`);
        const run = await boundaries("check", "--only", "C3", "--root", root);
        expect(run.stdout.startsWith(`C3 import-matrix ${file}: `), run.stdout).toBeTruthy();
      });
    });
  }

  // Why: helpers may import each other in a circle, and the walk must still end and find the
  // private file behind them. The live proof's allowance holds through a helper for the proof
  // alone: any other test reaching the same files through it fails.
  it("a test cannot reach private files through helpers, cycles included", async () => {
    await withTree(undefined, async (dir) => {
      const unit = join(dir, "packages/platform-db");
      mkdirSync(join(unit, "support"));
      mkdirSync(join(unit, "tests"), { recursive: true });
      writeFileSync(join(unit, "src/admin.ts"), "export const admin = 1;\n");
      writeFileSync(join(unit, "support/a.ts"), 'export type A = 1;\nexport { admin } from "./b.ts";\n');
      writeFileSync(
        join(unit, "support/b.ts"),
        'import type { A } from "./a.ts";\n\nexport type B = A;\nexport { admin } from "../src/admin.ts";\n',
      );
      const use = 'import { admin } from "../support/a.ts";\n\nexport const used = admin;\n';
      writeFileSync(join(unit, "tests/postgres.ts"), use);
      const proof = await boundaries("check", "--only", "C3", "--root", dir);
      expect(proof.stdout).toBe("boundaries passed: C3 passed (15 units)\n");

      writeFileSync(join(unit, "tests/other.test.ts"), use);
      const other = await boundaries("check", "--only", "C3", "--root", dir);
      expect(other.stdout).toBe(
        [
          "C3 tests-through-entry-points packages/platform-db/tests/other.test.ts: reaches packages/platform-db/src/admin.ts through packages/platform-db/support/a.ts → packages/platform-db/support/b.ts. Tests import their unit through its entry points like any caller, helpers included",
          "boundaries failed: C3 failed",
          "",
        ].join("\n"),
      );
    });
  });

  // Why: each form that passes a name on is a separate branch of the syntax walk, and a helper
  // that only builds on a private file must not be caught with them.
  it("a helper fails for every form that passes a private name on, and only those", async () => {
    await withTree(undefined, async (dir) => {
      const unit = join(dir, "packages/domain/alpha");
      mkdirSync(join(unit, "support"));
      mkdirSync(join(unit, "tests"), { recursive: true });
      writeFileSync(join(unit, "src/secret.ts"), "export const secret = 1;\nexport type Secret = number;\n");
      const from = '"../src/secret.ts"';
      const passing = {
        star: `export * from ${from};`,
        starAs: `export * as ns from ${from};`,
        namespace: `import * as ns from ${from};\nexport { ns };`,
        fallback: `import { secret } from ${from};\nexport default secret;`,
        constant: `import { secret } from ${from};\nconst local = secret;\nexport const other = local;`,
        member: `import * as ns from ${from};\nexport const other = ns.secret;`,
        type: `import type { Secret } from ${from};\nexport type Other = Secret;`,
        typeImport: `export type Other = import(${from}).Secret;`,
        destructured: `import * as ns from ${from};\nexport const { secret } = ns;`,
        typeOf: `import { secret } from ${from};\nexport type Other = typeof secret;`,
        parens: `import type { Secret } from ${from};\nexport type Other = (Secret);`,
      };
      const own = {
        call: `import { secret } from ${from};\nexport const read = (): number => secret;`,
        wrapper: `import { secret } from ${from};\nexport const wrapped = { secret };`,
        shape: `import type { Secret } from ${from};\nexport type Shape = { readonly n: Secret };`,
      };
      for (const [name, text] of Object.entries({ ...passing, ...own })) {
        writeFileSync(join(unit, `support/${name}.ts`), `${text}\n`);
        writeFileSync(join(unit, `tests/${name}.test.ts`), `import "../support/${name}.ts";\n`);
      }
      const run = await boundaries("check", "--only", "C3", "--root", dir);
      const failed = [...run.stdout.matchAll(/^C3 tests-through-entry-points \S+\/(\w+)\.test\.ts: /gm)].map(
        (m) => m[1],
      );
      expect(failed.sort()).toStrictEqual(Object.keys(passing).sort());
    });
  });

  // Why: a helper in tests/ is reported for its own import. Meeting the private file there first
  // must not hide the finding a second chain of the same test earns.
  it("a chain already reported does not hide another chain to the same file", async () => {
    await withTree(undefined, async (dir) => {
      const unit = join(dir, "packages/domain/alpha");
      mkdirSync(join(unit, "support"));
      mkdirSync(join(unit, "tests"), { recursive: true });
      writeFileSync(join(unit, "src/secret.ts"), "export const secret = 1;\n");
      writeFileSync(join(unit, "tests/direct.ts"), 'export { secret } from "../src/secret.ts";\n');
      writeFileSync(join(unit, "support/outer.ts"), 'export * from "./inner.ts";\n');
      writeFileSync(join(unit, "support/inner.ts"), 'export * from "../src/secret.ts";\n');
      writeFileSync(join(unit, "tests/two.test.ts"), 'import "./direct.ts";\nimport "../support/outer.ts";\n');
      const run = await boundaries("check", "--only", "C3", "--root", dir);
      expect(run.stdout).toMatch(
        /^C3 tests-through-entry-points packages\/domain\/alpha\/tests\/two\.test\.ts: reaches packages\/domain\/alpha\/src\/secret\.ts through packages\/domain\/alpha\/support\/outer\.ts → packages\/domain\/alpha\/support\/inner\.ts\. /m,
      );
    });
  });
});
