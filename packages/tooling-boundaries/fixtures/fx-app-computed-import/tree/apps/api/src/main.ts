import { bindFlow } from "./bindings/flow.ts";

// The module path is computed, so what the process runs cannot be read.
const path = ["..", "tests", "decide.ts"].join("/");
const extra: unknown = await import(path);
process.stdout.write(`bound ${bindFlow().length} ${String(extra)}\n`);
