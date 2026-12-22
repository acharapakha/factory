import { migrations } from "../migrations/index.ts";

type Row = Readonly<Record<string, unknown>>;

/** A statement is recognised by identity. A copy of one, or an object with other text, does not run. */
export interface Statement<P extends readonly unknown[], R> {
  readonly text: string;
  readonly decode: (row: Row) => R;
  /** Never set. It carries the parameter types. */
  readonly parameters?: P;
}

const declared = new WeakMap<object, "callback" | "private">();
let sealed = false;

export function declare<P extends readonly unknown[], R>(
  use: "callback" | "private",
  text: string,
  decode: (row: Row) => R,
): Statement<P, R> {
  if (sealed) throw new Error("A statement is declared when its module loads");
  const statement = Object.freeze({ text, decode });
  declared.set(statement, use);
  return statement;
}

type AreaQuery = { feature: string; table: string } & (
  | { select: readonly string[]; where?: readonly string[]; orderBy?: readonly string[] }
  | { insert: readonly string[] }
  | { update: readonly string[]; where: readonly string[] }
);

// Area modules supply identifiers only. Each column, including predicates, needs its own grant.
export function declareArea<P extends readonly unknown[], R>(
  query: AreaQuery,
  decode: (row: Row) => R,
): Statement<P, R> {
  if (sealed) throw new Error("A statement is declared when its module loads");
  const { feature, table } = query;
  const definition = migrations.find((m) => Object.hasOwn(m.tables, table))?.tables[table];
  const rights = definition?.rights?.filter((r) => r.feature === feature) ?? [];
  const columns = (op: "select" | "insert" | "update", names: readonly string[]) => {
    if (!names.length || !names.every((name) => rights.some((r) => r[op]?.includes(name))))
      throw new Error("Table access denied");
    return names.join(", ");
  };
  let parameter = 0;
  const next = () => `$${++parameter}`;
  const where = (keys: readonly string[]) => {
    columns("select", keys);
    return ` where ${keys.map((key) => `${key}=${next()}`).join(" and ")}`;
  };
  let text: string;
  if ("select" in query) {
    text = `select ${columns("select", query.select)} from public.${table}`;
    if (query.where) text += where(query.where);
    if (query.orderBy) text += ` order by ${columns("select", query.orderBy)}`;
  } else if ("insert" in query) {
    text = `insert into public.${table} (${columns("insert", query.insert)}) values (${query.insert.map(next).join(", ")})`;
  } else {
    columns("update", query.update);
    text = `update public.${table} set ${query.update.map((name) => `${name}=${next()}`).join(", ")}${where(query.where)}`;
  }
  return declare<P, R>("callback", text, decode);
}

/** For the live proof only: declares a statement of its own that callbacks may run. */
export const declareForLiveProofOnly = <P extends readonly unknown[], R>(
  text: string | AreaQuery,
  decode: (row: Row) => R,
) => (typeof text === "string" ? declare<P, R>("callback", text, decode) : declareArea<P, R>(text, decode));

/** Ends declaration. The first pool calls it, so text built while serving can never become a statement. */
export const seal = () => {
  sealed = true;
};

export const isDeclared = (candidate: object) => declared.has(candidate);
export const isForCallbacks = (candidate: object) => declared.get(candidate) === "callback";
