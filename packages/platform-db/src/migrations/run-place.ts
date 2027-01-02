import type { Expansion } from "../schema.ts";
import { allowQuestions } from "./allow-questions.ts";
import { id, key, scoped } from "./scoped.ts";

// The owner's choice of where agents work is a confirmed project change without a snapshot, like an archive.
const before = allowQuestions.facts?.[0]?.[3];
if (!before) throw new Error("Missing project change check");
const op = (name: string) => `((operation)::text = '${name}'::text)`;
const after = before.replace(op("archive"), `(${op("archive")} OR ${op("run_on_machine")} OR ${op("run_in_sandbox")})`);

const choice = { choice: "bigint", place: id, readable: "jsonb", commands: "jsonb" };

// Services only read both tables. The operator writes them with the confirmed change.
export const runPlace: Expansion = {
  tables: {
    // What each choice said. Choices count from one, as the revisions of their project changes do.
    place_choices: scoped("projects", choice, ["choice"], {
      rights: [{ feature: "projects", select: key(...Object.keys(choice)) }],
    }),
    // The choice under which an open ticket began. Zero is the time before the first one.
    place_holds: scoped("projects", { item_id: id, choice: "bigint" }, ["item_id"], {
      rights: [{ feature: "projects", select: key("item_id", "choice") }],
    }),
  },
  sql: [
    "alter table public.project_changes drop constraint project_change_operation",
    `alter table public.project_changes add constraint project_change_operation check ${after}`,
  ],
  facts: [["replace_check", "project_changes", before, after]],
};
