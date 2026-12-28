import type { Expansion } from "../schema.ts";
import { projectChanges } from "./project-changes.ts";
import { id, key, scoped } from "./scoped.ts";

const before = projectChanges.tables.project_changes?.checks?.[1];
if (!before) throw new Error("Missing project change check");
const path = "((operation)::text = 'add_protected_path'::text)";
const after = before.replace(path, `(${path} OR ((operation)::text = 'allow_questions'::text))`);

export const allowQuestions: Expansion = {
  tables: {
    question_holds: scoped("projects", { item_id: id, revision: "bigint" }, ["item_id"], {
      readers: ["session"],
      rights: [{ feature: "session", select: key("item_id") }],
    }),
    project_deny_sources: scoped(
      "projects",
      {
        sequence: "bigint",
        revision: "bigint",
        file_entries: "jsonb",
        added_entries: "jsonb",
      },
      ["sequence"],
    ),
  },
  // PostgreSQL assigned the old constraint its name. Identify it by its checked expression.
  sql: [
    `do $$ declare prior name;
    begin
      select conname into strict prior from pg_catalog.pg_constraint
      where conrelid='public.project_changes'::regclass and contype='c'
        and pg_catalog.pg_get_expr(conbin,conrelid)=$old$${before}$old$;
      execute format('alter table public.project_changes drop constraint %I',prior);
    end $$`,
    `alter table public.project_changes add constraint project_change_operation check ${after}`,
  ],
  facts: [["replace_check", "project_changes", before, after]],
};
