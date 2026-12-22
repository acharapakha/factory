// Code loaded from a file URL, which can point anywhere.
import { decide } from "file:///tmp/logic.ts";
import { bindFlow } from "./bindings/flow.ts";

process.stdout.write(`bound ${bindFlow().length} ${String(decide)}\n`);
