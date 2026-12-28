// Which commands a ticket names. The host runs them, and the ship gate asks the owner when one of them did not pass.

/** The description, from the ticket as the intake quotes it: one line of JSON after the first line. */
function descriptionIn(objective: string): string | undefined {
  try {
    const ticket: unknown = JSON.parse(objective.split("\n", 2)[1] ?? "");
    if (typeof ticket !== "object" || ticket === null || !("description" in ticket)) return undefined;
    const { description } = ticket;
    if (typeof description !== "object" || description === null || !("text" in description)) return undefined;
    return typeof description.text === "string" ? description.text : undefined;
  } catch {
    return undefined;
  }
}

/**
 * All commands in the checkboxes of the ticket's description, also those that the host doesn't run. A comment can come
 * from anybody, so none is read. Undefined when the ticket can't be read, so nobody knows whether it names any.
 */
export function namedCommands(objective: string): string[] | undefined {
  const boxes = descriptionIn(objective)
    ?.split("\n")
    .filter((line) => /^\s*[-*] \[[ xX]\] /.test(line));
  const commands = boxes
    ?.flatMap((line) => Array.from(line.matchAll(/`([^`]+)`/g), ([, code = ""]) => code.trim()))
    .filter((code) => /^(node --test|pnpm)\s/.test(code));
  return commands && [...new Set(commands)];
}
