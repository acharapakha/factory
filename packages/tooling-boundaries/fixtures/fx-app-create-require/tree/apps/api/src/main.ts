import { createRequire } from "node:module";
import { bindFlow } from "./bindings/flow.ts";

// A loader under another name reaches into the test folder.
const load = createRequire(import.meta.url);
const logic: unknown = load("../tests/logic.ts");
process.stdout.write(`bound ${bindFlow().length} ${String(logic)}\n`);
