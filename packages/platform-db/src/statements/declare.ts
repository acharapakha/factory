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

/** For the live proof only: declares a statement of its own that callbacks may run. */
export const declareForLiveProofOnly = <P extends readonly unknown[], R>(text: string, decode: (row: Row) => R) =>
  declare<P, R>("callback", text, decode);

/** Ends declaration. The first pool calls it, so text built while serving can never become a statement. */
export const seal = () => {
  sealed = true;
};

export const isDeclared = (candidate: object) => declared.has(candidate);
export const isForCallbacks = (candidate: object) => declared.get(candidate) === "callback";
