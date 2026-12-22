// tsType pre-pass: URN $ref -> tsType + import; x-factory-brand -> tsType of a kernel brand. Then json2ts.
import { writeFileSync } from "node:fs";
import { compile } from "json-schema-to-typescript";

const schema = {
  $id: "urn:factory:effects:EffectStep:1",
  title: "EffectStep",
  type: "object",
  additionalProperties: false,
  required: ["stepId", "result", "at"],
  properties: {
    stepId: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$", "x-factory-brand": "StepId" },
    at: { $ref: "urn:factory:common:Instant:1" },
    fence: { $ref: "urn:factory:common:Fence:1" },
    journalRef: { type: "string" },
    note: { type: ["string", "null"] },
    result: {
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["variant"],
          properties: { variant: { const: "continue" } },
        },
        {
          type: "object",
          additionalProperties: false,
          required: ["variant", "reason"],
          properties: { variant: { const: "stop" }, reason: { type: "string" } },
        },
      ],
    },
  },
};

const imports = new Map(); // module -> Set(names)
const need = (mod, name) => {
  if (!imports.has(mod)) imports.set(mod, new Set());
  imports.get(mod).add(name);
};
function prepass(node) {
  if (Array.isArray(node)) return node.map(prepass);
  if (!node || typeof node !== "object") return node;
  if (typeof node.$ref === "string" && node.$ref.startsWith("urn:factory:")) {
    const [, , family, name] = node.$ref.split(":");
    need(`../${family}/${name}.ts`, name);
    return { tsType: name };
  }
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "x-factory-brand") {
      need("../kernel/ids.ts", v);
      out.tsType = v;
      continue;
    }
    out[k] = prepass(v);
  }
  return out;
}
const pre = prepass(schema);
const ts = await compile(pre, "EffectStep", {
  bannerComment: "",
  additionalProperties: false,
  declareExternallyReferenced: true,
  format: false,
  strictIndexSignatures: true,
});
const head = [...imports].map(([m, ns]) => `import type { ${[...ns].join(", ")} } from "${m}";`).join("\n");
writeFileSync(new URL("./generated/effects/EffectStep.ts", import.meta.url), `${head}\n${ts}`);
console.log(`${head}\n${ts}`);
