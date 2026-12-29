import { text } from "node:stream/consumers";
import { act } from "./act.ts";

export type { Helpers, Work } from "./act.ts";

const [controlFile = "", ...args] = process.argv.slice(2);
// Only a session gets its rules in a file. The version and the short questions are for the other stand-in.
if (args.includes("--append-system-prompt-file"))
  await act(controlFile, args, await text(process.stdin), process.stdout);
else await import("./fake-claude.ts");
