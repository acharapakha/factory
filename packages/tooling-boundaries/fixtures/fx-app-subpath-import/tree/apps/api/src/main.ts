// A subpath import maps to a file outside src/main.ts and src/bindings/.
import { decide } from "#logic";
import { bindFlow } from "./bindings/flow.ts";

process.stdout.write(`bound ${bindFlow().length} ${String(decide)}\n`);
