import { globSync } from "node:fs";

export function postgresTestFiles(script: string, cwd: string): string[] {
  const sources = new Map(
    Array.from(
      script.matchAll(/^(\w+)=\(([^)]*)\)|^(\w+)=(apps\/\S+\.ts)$/gm),
      ([, array, contents, scalar, value]) => [
        array ?? scalar,
        (contents ?? value ?? "")
          .replace(/^\s*#.*$/gm, "")
          .trim()
          .split(/\s+/)
          .filter(Boolean),
      ],
    ),
  );
  const excluded = new Set(
    ["races", "inventory", "setup", "approvals", "items", "isolation"].flatMap((key) => sources.get(key) ?? []),
  );
  sources.set(
    "features",
    globSync("{apps,packages}/**/*.postgres.ts", {
      cwd,
      exclude: ["**/node_modules/**", "**/fixtures/**"],
    })
      .filter((file) => !excluded.has(file))
      .sort(),
  );
  return Array.from(script.matchAll(/^ {4}printf '(\w+) %s\\n' (.*)$/gm), ([, part, variables = ""]) =>
    Array.from(variables.matchAll(/"\$(?:\{(\w+)\[(@|\d+)\]\}|(\w+))"/g), ([, array, index, scalar]) => {
      const files = sources.get(array ?? scalar) ?? [];
      return index === undefined || index === "@" ? files : files.slice(Number(index), Number(index) + 1);
    })
      .flat()
      .map((file) => `${part} ${file}`),
  ).flat();
}
