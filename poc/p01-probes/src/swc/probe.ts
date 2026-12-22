// Probe (c): @swc/core parses TS 7 syntax and reports type-only imports; compare with typescript/sync (TS 7.1 native API).
import { readFileSync } from "node:fs";
import { parseSync } from "@swc/core";

const file = new URL("./sample.ts", import.meta.url).pathname;
const src = readFileSync(file, "utf8");

type Node = { type: string; [k: string]: unknown };
const t0 = performance.now();
const mod = parseSync(src, { syntax: "typescript", target: "es2024" });
const swcMs = performance.now() - t0;
console.log(`swc parseSync: ${mod.body.length} top-level items, ${swcMs.toFixed(1)} ms`);
for (const item of mod.body as unknown as Node[]) {
  if (item.type === "ImportDeclaration") {
    const specs = (item.specifiers as Node[]).map(
      (s) => `${(s.local as Node).value as string}${s.isTypeOnly ? "(type)" : ""}`,
    );
    const with_ = item.with ? " with{...}" : "";
    console.log(`  import typeOnly=${String(item.typeOnly)} from ${(item.source as Node).value as string} [${specs.join(", ")}]${with_}`);
  } else if (item.type === "ExportAllDeclaration" || item.type === "ExportNamedDeclaration") {
    console.log(`  ${item.type} typeOnly=${String(item.typeOnly)} from ${((item.source as Node | null)?.value as string) ?? "-"}`);
  }
}
// Find the dynamic import call anywhere in the tree.
const found: string[] = [];
const walk = (n: unknown): void => {
  if (Array.isArray(n)) {
    for (const c of n) walk(c);
    return;
  }
  if (n && typeof n === "object") {
    const o = n as Node;
    if (o.type === "CallExpression" && (o.callee as Node).type === "Import") found.push("dynamic import()");
    if (o.type === "UsingDeclaration" || (o.type === "VariableDeclaration" && o.kind === "await using")) found.push("await using");
    if (o.type === "TsSatisfiesExpression") found.push("satisfies");
    if (o.type === "ClassProperty" && o.isAccessor === true) found.push("accessor (ClassProperty)");
    if (o.type === "AutoAccessor") found.push("accessor (AutoAccessor)");
    if (o.type === "TsTypeParameter" && o.const === true) found.push("const type parameter");
    for (const v of Object.values(o)) walk(v);
  }
};
walk(mod.body);
console.log(`  constructs seen: ${[...new Set(found)].join(", ")}`);

// The same file through TypeScript 7.1's out-of-process API.
const { API } = await import("typescript/sync");
const t1 = performance.now();
const api = new API({ cwd: process.cwd() });
const sf = api.createSourceFile(file, src);
const tsMs = performance.now() - t1;
const s = sf.sourceFile as unknown as { statements: ReadonlyArray<{ kind: number }> };
console.log(`typescript/sync createSourceFile: ${s.statements.length} statements, ${tsMs.toFixed(1)} ms incl. process start`);
sf.dispose();
