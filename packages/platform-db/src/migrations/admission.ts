import type { Expansion } from "../schema.ts";
import { id, scoped } from "./scoped.ts";

export const admission: Expansion = {
  tables: {
    admission_policy: scoped(
      "intake",
      { mode: id, max_open: "integer", revision: "integer", draining: "boolean" },
      [],
      {
        checks: ["((mode)::text = ANY (ARRAY['manual'::text, 'auto'::text]))", "(max_open >= 1)", "(revision >= 1)"],
      },
      ["mode", "max_open", "revision", "draining"],
    ),
  },
};
