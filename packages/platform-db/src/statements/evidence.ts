import { counter } from "./core.ts";
import { declare } from "./declare.ts";

export const lockLabels = declare<[], number>("callback", "select public.lock_labels() as cursor_id", (row) =>
  counter(row.cursor_id),
);
export const raiseLabels = declare<[string], number>("callback", "select public.raise_labels($1) as cursor_id", (row) =>
  counter(row.cursor_id),
);
export const appendContent = declare<[string], string>(
  "callback",
  "select public.append_content($1) as outcome",
  (row) => {
    if (typeof row.outcome !== "string") throw new Error("Invalid append outcome");
    return row.outcome;
  },
);
