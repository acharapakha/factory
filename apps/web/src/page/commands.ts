// The only place that makes a command to copy. Whatever is in one runs in the owner's terminal.

/** The one shape of all IDs in the factory's contracts. No sign in it means anything to a shell. */
const ID = /^[A-Za-z0-9][A-Za-z0-9._:~-]{0,127}$/;
export const isId = (text: string): boolean => ID.test(text);

/** The command, or undefined when an ID is not one: it can come from the page's address or from an answer. */
export function commandFor(
  projectId: string,
  ...[verb, id]: ["list", id?: undefined] | ["status" | "approve" | "reject" | "diff", id: string]
): string | undefined {
  if (!isId(projectId) || (id !== undefined && !isId(id))) return undefined;
  const words = ["node apps/cli/src/main.ts --project", projectId, verb, ...(id === undefined ? [] : [id])];
  return [...words, ...(verb === "reject" ? ['"<reason>"'] : [])].join(" ");
}
