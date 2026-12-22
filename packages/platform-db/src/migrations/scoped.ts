import type { Table } from "../schema.ts";

export const id = "varchar(128)";
export const key = (...names: string[]) => ["project_id", ...names];

export function scoped(
  owner: string,
  fields: Record<string, string>,
  primary: string[],
  options: Partial<Table> = {},
  update?: string[],
): Table {
  const columns = { project_id: "uuid", ...fields };
  const names = Object.keys(columns);
  return {
    scope: "tenant",
    owner,
    columns,
    key: key(...primary),
    rights: [{ feature: owner, insert: names, select: names, ...(update ? { update } : {}) }],
    ...options,
  };
}
