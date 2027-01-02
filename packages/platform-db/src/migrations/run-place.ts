import type { Expansion } from "../schema.ts";
import { allowQuestions } from "./allow-questions.ts";

// The owner's choice of where agents work is a confirmed project change without a snapshot, like an archive.
const before = allowQuestions.facts?.[0]?.[3];
if (!before) throw new Error("Missing project change check");
const op = (name: string) => `((operation)::text = '${name}'::text)`;
const after = before.replace(op("archive"), `(${op("archive")} OR ${op("run_on_machine")} OR ${op("run_in_sandbox")})`);

export const runPlace: Expansion = {
  tables: {},
  sql: [
    "alter table public.project_changes drop constraint project_change_operation",
    `alter table public.project_changes add constraint project_change_operation check ${after}`,
  ],
  facts: [["replace_check", "project_changes", before, after]],
};
