// Code loaded by an absolute path.
import { decide } from "/tmp/logic.ts";
import { bindFlow } from "./bindings/flow.ts";

process.stdout.write(`bound ${bindFlow().length} ${String(decide)}\n`);
