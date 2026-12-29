import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join, matchesGlob } from "node:path";

const root = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");

interface LintConfig {
  readonly linter?: {
    readonly enabled?: boolean;
    readonly includes?: string[];
    readonly rules?: {
      readonly preset?: string;
      readonly suspicious?: Record<string, string | { level: string }>;
    };
  };
  readonly includes?: string[];
  readonly extends?: string[];
  readonly overrides?: LintConfig[];
}

describe("ci logs programs", () => {
  it("the PostgreSQL runner prints the parallel proof logs before tearing down Compose", () => {
    const script = read("packages/platform-db/tests/postgres.sh");
    const cleanup = script.match(/^cleanup\(\) \{\n([\s\S]*?)^\}/m)?.[1];
    expect(cleanup).toMatch(
      /wait\n[\s\S]*if \[\[ -f \$log \]\]; then cat "\$log"; fi[\s\S]*down --volumes --remove-orphans/,
    );
    expect(script).toContain("trap cleanup EXIT");
    expect(script).toContain('> "$scratch/other.log" 2>&1 & other=$!');
    expect(script).toContain('wait "$other" || status=$?');
    expect(script).not.toMatch(/^(?:temporal|sessions)=\(|temporal-schema|TEMPORAL_ADDRESS=/m);
  });

  for (const [file, rule] of [
    ["scripts/isolation-report.ts", "noUndeclaredEnvVars"],
    ["packages/domain/policy/tests/critical.test.ts", "noTemplateCurlyInString"],
  ] as const) {
    it(`lint still applies ${rule} outside its exceptions`, () => {
      const config: LintConfig = JSON.parse(read("biome.json"));
      const configs = [...(config.extends ?? []).map((path): LintConfig => JSON.parse(read(path))), config];
      const matches = (patterns: string[] = ["**"]) =>
        patterns.reduce((included, pattern) => {
          const excluded = pattern.startsWith("!");
          return matchesGlob(file, excluded ? pattern.slice(1) : pattern) ? !excluded : included;
        }, false);
      expect(config.linter?.rules?.preset).toBe("recommended");
      expect(read(file)).toContain(`biome-ignore lint/suspicious/${rule}:`);
      expect(read(file)).not.toMatch(new RegExp(`biome-ignore-all lint/suspicious/${rule}\\b`));
      for (const { linter } of configs.flatMap((entry) => [
        entry,
        ...(entry.overrides ?? []).filter(({ includes }) => matches(includes)),
      ])) {
        expect(linter?.enabled).not.toBe(false);
        expect(matches(linter?.includes)).toBe(true);
        const setting = linter?.rules?.suspicious?.[rule];
        expect(typeof setting === "object" ? setting.level : setting).not.toBe("off");
      }
    });
  }
});
