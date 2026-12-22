import { bindFlow } from "./bindings/flow.ts";

// The process exports through a helper instead of an assignment.
const decide = (): boolean => true;
Object.assign(exports, { decide, bound: bindFlow() });
