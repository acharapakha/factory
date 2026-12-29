import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ciJobs } from "./ci-jobs.ts";

const testCleanups: (() => unknown)[] = [];
function registerTestCleanup(cleanup: () => unknown): void {
  testCleanups.push(cleanup);
}

const action = readFileSync(new URL("../.github/actions/discover/action.yml", import.meta.url), "utf8");

function testShards(value?: unknown): string[] {
  const limits = action.match(
    /testShards: \(\.ci\.testShards \| if \. == null then (\d+) else \. end\s+\| if type == "number" and \. == floor and \. >= (\d+) and \. <= (\d+)/,
  );
  const range = action.match(
    /then \. as \$total \| \[range\((\d+); \$total \+ (\d+)\) \| "([^"]+)"\]\s+else error\("([^"]+)"\)/,
  );
  if (!limits || !range) expect.unreachable("missing shard filter");
  const [, fallback, minimum, maximum] = limits;
  const [, first, end, label = "", error] = range;
  const count = value ?? Number(fallback);
  if (typeof count !== "number" || !Number.isInteger(count) || count < Number(minimum) || count > Number(maximum))
    throw new Error(error);
  return Array.from({ length: count + Number(end) - Number(first) }, (_, index) =>
    label.replace(String.raw`\(.)`, String(index + Number(first))).replace(String.raw`\($total)`, String(count)),
  );
}

function packageSelection(manifests: Readonly<Record<string, string>>) {
  const root = mkdtempSync(join(tmpdir(), "discover-"));
  registerTestCleanup(() => rmSync(root, { recursive: true, force: true }));
  const files = Object.keys(manifests);
  const current = new Map(Object.entries(manifests));
  const before = new Map<string, string>();
  const write = (file: string, text: string) => {
    current.set(file, text);
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  for (const [file, text] of current) write(file, text);
  const jobs = ciJobs({ files: () => files, proofs: () => [], before: (file) => before.get(file) }, (file) =>
    join(root, file),
  );
  return (path: string, text: string) => {
    before.clear();
    const previous = current.get(path);
    if (previous !== undefined) before.set(path, previous);
    write(path, text);
    const affected = jobs.affected([path]);
    return files.flatMap((file) => {
      const id = dirname(file).split("/").at(-1);
      if (!affected(`package (${id}) / test`)) return [];
      const manifest: { name: string; scripts: Record<string, string>; ci?: { testShards: unknown } } = JSON.parse(
        current.get(file) ?? "",
      );
      return [
        {
          id,
          name: manifest.name,
          scripts: Object.keys(manifest.scripts).sort(),
          shards: testShards(manifest.ci?.testShards),
        },
      ];
    });
  };
}

describe("discover", () => {
  it("discover expands the test shard count and defaults to one test job", () => {
    expect(testShards()).toStrictEqual(["1/1"]);
    expect(testShards(2)).toStrictEqual(["1/2", "2/2"]);
    expect(() => testShards(1.5)).toThrow(/ci\.testShards must be an integer/);
    expect(action).toContain("set -euo pipefail");
    expect(action).toMatch(/' "\$dir\/package\.json" \|\| exit \$\?\s+done \\\n\s+\| jq -sc \./);
    expect(action).toContain('echo "packages=$packages" >> "$GITHUB_OUTPUT"');
  });

  // Why: a package that is left out of the list is not tested before the merge.
  it("discover selects what a pull request changes", () => {
    expect(action).toMatch(/SINCE: \$\{\{ inputs\.since \}\}/);
    expect(action).toContain('git diff --name-only --no-renames -z "$SINCE" HEAD');
    expect(action).toContain('git diff --name-only --no-renames --diff-filter=M "$SINCE" HEAD');
    expect(action).toContain('git show "$SINCE:$file" | jq -c --arg file "$file" --slurpfile now "$file"');
    expect(action).toContain('| select($rest == $same and all(type == "object" and (to_entries | all(');
    expect(action).toContain(
      String.raw`(.key | test("^\\.(/[^*]+)?$")) and (.value | type == "string" and test("^\\./[^*]+\\.ts$"))`,
    );
    expect(action).toContain("| select($after + $before == $after and $after != $before)");
    expect(action).toContain(String.raw`split("\u0000") | map(select(length > 0)) as $files`);
    expect(action).toContain(
      String.raw`| if $files - $exports | any(. == "scripts/ci-jobs.ts" or test("(^|/)(package|tsconfig[\\w.-]*)\\.json$") or`,
    );
    expect(action).toContain(
      String.raw`(test("^(apps/|packages/|docs/|deploy/local/|images/|scripts/|[^/]+\\.md$|\\.github/dependabot\\.yml$)") | not))`,
    );
    expect(action).toContain("then null");
    expect(action).toContain('else [$packages[].dir as $dir | select($files | any(startswith($dir + "/"))) | $dir]');
    expect(action).toContain('if [ "$touched" != null ]; then');
    expect(action).toContain("map(select(.dir as $d | $touched | index($d)))");

    const manifestFor = (name: string) =>
      JSON.stringify({
        name,
        version: "1.0.0",
        scripts: { test: "bun test", typecheck: "tsc", build: "tsc" },
        dependencies: name === "other" ? { one: "workspace:*" } : {},
      });
    const initialManifest = manifestFor("one");
    const select = packageSelection({
      "packages/one/package.json": initialManifest,
      "packages/other/package.json": manifestFor("other"),
    });
    const selected = (path: string, text = "changed\n") =>
      select(path, text).map(({ name, scripts, shards }) => [name, scripts, shards]);
    expect(selected("docs/page.md")).toStrictEqual([]);
    const full = (name: string) => [name, ["build", "test", "typecheck"], ["1/1"]];
    expect(selected("packages/one/cases.json")).toStrictEqual([full("one")]);
    // As scripts/ci-jobs.ts: new plain exports change their own package, and anything else in a manifest changes all.
    const manifest = JSON.parse(initialManifest);
    const exporting = (changed: object) =>
      selected("packages/one/package.json", JSON.stringify({ ...manifest, ...changed }));
    const first = { ".": "./index.ts" };
    expect(exporting({ exports: first })).toStrictEqual([full("one")]);
    for (const changed of [
      { exports: { ".": "./other.ts" } },
      { exports: { ".": "./other.ts", "./any/*": "./*.ts" } },
      { exports: { "./*": "./index.ts" } },
      { exports: ["./index.ts"] },
      // The map before has to be plain, too.
      { exports: first },
      { exports: { ...first, "./tsconfig.json": "./tsconfig.json" } },
      { exports: null },
      { exports: { import: "./index.ts" } },
      { exports: false },
      { exports: first, version: "1.0.1" },
    ])
      expect(exporting(changed), JSON.stringify(changed)).toStrictEqual([full("one"), full("other")]);
    expect(selected("scripts/tool.ts")).toStrictEqual([]);
    expect(selected("scripts/ci-jobs.ts")).toStrictEqual([full("one"), full("other")]);
    expect(selected(".nvmrc")).toStrictEqual([full("one"), full("other")]);
  });

  it("a viewer-only change selects the CLI terminal tests", () => {
    expect(action).toContain('if index("apps/viewer") then . + ["apps/cli"] else . end');
    const select = packageSelection(
      Object.fromEntries(
        ["cli", "other", "viewer"].map((app) => [
          `apps/${app}/package.json`,
          JSON.stringify({ name: `@acharapakha/factory-${app}`, scripts: { test: "bun test" } }),
        ]),
      ),
    );
    expect(
      select("apps/viewer/main.ts", "")
        .filter(({ scripts }) => scripts.includes("test"))
        .map(({ id }) => id),
    ).toStrictEqual(["cli", "viewer"]);
  });
});

afterEach(async () => {
  const errors: unknown[] = [];
  for (const cleanup of testCleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "Test cleanup failed");
});
