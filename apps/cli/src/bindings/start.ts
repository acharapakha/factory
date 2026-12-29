import { environmentBinding } from "../commands.ts";
import type { Io } from "../registry.ts";
import { factoryRegistry } from "../verbs.ts";

export function main(argv: readonly string[], env: NodeJS.ProcessEnv, io: Io) {
  return factoryRegistry(() => environmentBinding(env), { env }).run(argv, io);
}
