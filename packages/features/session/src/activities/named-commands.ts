// Which commands a ticket names. The host runs them, and the ship gate asks the owner when one of them did not pass.
const MAX_COMMANDS = 20;
const MAX_LENGTH = 1000;

/** The description, from the ticket as the intake quotes it: one line of JSON after the first line. */
function descriptionIn(objective: string): string {
  try {
    const ticket: unknown = JSON.parse(objective.split("\n", 2)[1] ?? "");
    if (typeof ticket !== "object" || ticket === null || !("description" in ticket)) return "";
    const { description } = ticket;
    if (typeof description !== "object" || description === null || !("text" in description)) return "";
    return typeof description.text === "string" ? description.text : "";
  } catch {
    return "";
  }
}

/** The commands in the checkboxes of the ticket's description. A comment can come from anybody, so none is read. */
export function namedCommands(objective: string): string[] {
  const boxes = descriptionIn(objective)
    .split("\n")
    .filter((line) => /^\s*[-*] \[[ xX]\] /.test(line));
  const commands = boxes
    .flatMap((line) => Array.from(line.matchAll(/`([^`]+)`/g), ([, code = ""]) => code.trim()))
    .filter((code) => /^(node --test|pnpm) /.test(code) && code.length <= MAX_LENGTH && !/\p{Cc}/u.test(code));
  return [...new Set(commands)].slice(0, MAX_COMMANDS);
}
