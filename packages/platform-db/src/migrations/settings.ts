import type { Expansion } from "../schema.ts";
import { id, key, scoped } from "./scoped.ts";

const layer = {
  revision: "bigint",
  layer_hash: "digest",
  layer_values: "jsonb",
  writer: "jsonb",
  effective_from: "instant",
};
const pair = key("policy_version", "policy_hash");

// Only an installation insert can move the global pointer. A failed compare aborts both writes.
const body = `
begin
 if new.machine_key<>sha256(convert_to(new.machine_id,'UTF8')) or
    (new.revision<>1 and not exists(select from public.machines where machine_key=new.machine_key))
 then raise exception 'invalid machine revision'; end if;
 insert into public.machines values(new.machine_key,new.revision,new.layer_hash)
 on conflict (machine_key) do update set layer_revision=excluded.layer_revision,layer_hash=excluded.layer_hash
 where machines.layer_revision=excluded.layer_revision-1;
 if not found then raise exception 'stale machine layer'; end if;
 return null;
end;`;
export const settings: Expansion = {
  tables: {
    settings_layers: scoped("settings", { layer: id, subject_id: id, ...layer }, ["layer", "subject_id", "revision"]),
    machine_layers: scoped(
      "settings",
      { machine_id: id, machine_key: "digest", ...layer },
      ["machine_id", "revision"],
      { scope: "installation" },
    ),
    machines: {
      scope: "global",
      owner: "settings",
      columns: { machine_key: "digest", layer_revision: "bigint", layer_hash: "digest" },
      key: ["machine_key"],
      rights: [{ feature: "settings", select: ["machine_key", "layer_revision", "layer_hash"] }],
    },
    policy_revisions: scoped(
      "settings",
      { policy_version: "bigint", policy_hash: "digest", source_revisions: "jsonb", rules: "jsonb" },
      ["policy_version"],
      { unique: [{ columns: pair }] },
    ),
    settings_snapshots: scoped(
      "settings",
      {
        machine_id: id,
        revision: "bigint",
        snapshot_id: id,
        policy_version: "bigint",
        policy_hash: "digest",
        snapshot_hash: "digest",
        layer_revisions: "jsonb",
        snapshot: "jsonb",
      },
      ["machine_id", "revision"],
      {
        unique: [{ columns: key("snapshot_id") }],
        foreignKeys: [{ table: "policy_revisions", columns: pair, target: pair }],
      },
    ),
  },
  sql: [
    `CREATE FUNCTION public.point_machine() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$${body}$$`,
    "CREATE CONSTRAINT TRIGGER point_machine AFTER INSERT ON public.machine_layers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.point_machine()",
  ],
  facts: [
    ["routine", "public", "point_machine", "", "trigger", body],
    ["trigger", "machine_layers", "point_machine", "point_machine"],
  ],
};
