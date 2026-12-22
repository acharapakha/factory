// Starts the process: runs each binding, which registers what it binds.
import { bindFlow } from "./bindings/flow.ts";

process.stdout.write(`bound ${bindFlow().length}\n`);
