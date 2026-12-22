const head = "ignore";

export function label(): string {
  const head = "keep";
  return head;
}

export const bundlerOptions = { [`${head}Modules`]: ["net"] };
