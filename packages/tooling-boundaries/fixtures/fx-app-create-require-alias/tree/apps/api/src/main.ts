import { createRequire as makeRequire } from "node:module";
import { bindFlow } from "./bindings/flow.ts";

// The loader factory under another name.
const logic: unknown = makeRequire(import.meta.url)("../tests/logic.ts");
process.stdout.write(`bound ${bindFlow().length} ${String(logic)}\n`);
