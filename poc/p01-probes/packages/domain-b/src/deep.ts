// Deep import past the exports map (not exported; nodenext rejects it at typecheck).
// @ts-expect-error -- the probe asserts that the exports map hides this path
import { secret } from "@acharapakha/factory-domain-a/src/internal.ts";
export const deep = secret;
