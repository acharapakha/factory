const MAX_COMMANDS = 20;
const MAX_LENGTH = 1000;

/**
 * The commands of a ticket's description: those that the factory will run, and the rest. It follows `namedCommands` in
 * `packages/features/session/src/activities/named-commands.ts` and the limits in `host/named-checks.ts` beside it, which
 * the terminal may not import.
 */
export function ticketCommands(description: string): { run: string[]; rest: string[] } {
  const boxes = description.split("\n").filter((line) => /^\s*[-*] \[[ xX]\] /.test(line));
  const named = new Set(
    boxes
      .flatMap((line) => Array.from(line.matchAll(/`([^`]+)`/g), ([, code = ""]) => code.trim()))
      .filter((code) => /^(node --test|pnpm)\s/.test(code)),
  );
  const run = [...named].filter((code) => code.length <= MAX_LENGTH && !/\p{Cc}/u.test(code)).slice(0, MAX_COMMANDS);
  return { run, rest: [...named].filter((code) => !run.includes(code)) };
}
