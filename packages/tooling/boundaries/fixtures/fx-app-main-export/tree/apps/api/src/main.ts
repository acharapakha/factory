import { bindFlow } from "./bindings/flow.ts";

// The process hands out a value other packages could import.
export const bound = bindFlow();
