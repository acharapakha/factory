const MAX_COMMANDS = 20;
const MAX_LENGTH = 1000;

/**
 * The commands of a ticket's description that the factory will run. It follows `namedCommands` in
 * `packages/features/session/src/activities/host/named-checks.ts`, which the terminal may not import.
 */
export function ticketCommands(description: string): string[] {
  const boxes = description.split("\n").filter((line) => /^\s*[-*] \[[ xX]\] /.test(line));
  const commands = boxes
    .flatMap((line) => Array.from(line.matchAll(/`([^`]+)`/g), ([, code = ""]) => code.trim()))
    .filter((code) => /^(node --test|pnpm) /.test(code) && code.length <= MAX_LENGTH && !/\p{Cc}/u.test(code));
  return [...new Set(commands)].slice(0, MAX_COMMANDS);
}
