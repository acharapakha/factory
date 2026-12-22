// Generate standalone ESM validators, rewrite require() into static imports, emit .d.ts.
import { writeFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { _ } from "ajv/dist/compile/codegen/index.js";
import standaloneCode from "ajv/dist/standalone/index.js";
import { instant, probeResult } from "./schema.mjs";

const dateTime = (s) => !Number.isNaN(Date.parse(s));
const ajv = new Ajv2020({
  strict: true,
  allErrors: true,
  discriminator: true,
  code: { source: true, esm: true, formats: _`require("./formats.js")` },
  formats: { "date-time": dateTime },
});
ajv.addSchema(instant);
ajv.addSchema(probeResult);
let src = standaloneCode(ajv, { validateProbeResult: "urn:factory:effects:ProbeResult:1" });

const before = [...src.matchAll(/require\(([^)]*)\)/g)].map((m) => m[0]);
console.log("require() calls before rewrite:", before);
// Rewrite: every require("m") expression becomes a hoisted static import binding.
// CJS runtime modules: namespace.default is module.exports, so `req.default` in the code still works.
// ESM formats module: namespace.default is the formats object.
let n = 0;
const imports = [];
src = src.replace(/require\("([^"]+)"\)/g, (_m, mod) => {
  const spec = mod.startsWith(".") || mod.endsWith(".js") ? mod : `${mod}.js`;
  const name = `req${n++}`;
  imports.push(`import * as ${name}__ns from "${spec}";\nconst ${name} = ${name}__ns.default ?? ${name}__ns;`);
  return name;
});
src = `${imports.join("\n")}\n${src}`;
const left = src.match(/require\(/g);
console.log("rewritten:", n, "remaining require(:", left ? left.length : 0);
writeFileSync(new URL("./generated/validators.raw.txt", import.meta.url), before.join("\n"));
writeFileSync(new URL("./generated/validators.js", import.meta.url), src);
writeFileSync(
  new URL("./generated/validators.d.ts", import.meta.url),
  `import type { ErrorObject } from "ajv";
export type ProbeResult =
  | { readonly variant: "absent"; readonly authoritative: boolean; readonly at: string }
  | { readonly variant: "present_matching"; readonly ref: string; readonly tags: readonly string[]; readonly journalRef?: string };
export interface Validator<T> { (data: unknown): data is T; errors?: ErrorObject[] | null }
export declare const validateProbeResult: Validator<ProbeResult>;
`,
);
if (left) process.exit(1);
