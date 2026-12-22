import {
  type Cohort,
  type ItemLink,
  type ItemState,
  validateCohort,
  validateId,
  validateItemLink,
  validateItemState,
} from "@acharapakha/factory-contracts";
import { counter } from "./core.ts";
import { declare } from "./declare.ts";

export interface Traversal {
  stageId: string;
  traversalId: string;
}
export interface Item {
  status: ItemState;
  depth: number;
  workType: string | null;
  cohort: Cohort;
  manifestId: string | null;
  revision: number;
  factRef: string;
  route: Traversal[];
  edges: { edgeId: string; count: number; cap: number | null; revision: number }[];
  links: ItemLink[];
}
export function traversal(v: unknown): v is Traversal {
  return (
    !!v &&
    typeof v === "object" &&
    "stageId" in v &&
    validateId(v.stageId) &&
    "traversalId" in v &&
    validateId(v.traversalId)
  );
}
export const item = declare<[string], Item>(
  "callback",
  `
select status,depth,work_type,cohort,manifest_id,route,revision,fact_ref,
 array(select jsonb_build_object('edgeId',edge_id,'count',taken,'cap',cap,'revision',e.revision)
 from public.edge_counter_projection e where e.project_id=i.project_id and e.item_id=i.item_id order by edge_id) edges,
 array(select jsonb_build_object('projectId',project_id,'sourceItemId',from_item,'targetItemId',to_item,'kind',kind,'evidenceRef',cause)
 from public.item_links l where l.project_id=i.project_id and l.to_item=i.item_id order by from_item,kind) links
 from public.items_projection i where item_id=$1`,
  (row) => {
    const {
      status,
      depth,
      work_type: workType,
      cohort,
      manifest_id: manifestId,
      route,
      edges,
      links,
      fact_ref: factRef,
    } = row;
    if (
      !validateItemState(status) ||
      typeof depth !== "number" ||
      !validateCohort(cohort) ||
      !validateId(factRef) ||
      (workType !== null && !validateId(workType)) ||
      (manifestId !== null && !validateId(manifestId)) ||
      !Array.isArray(route) ||
      !route.every(traversal) ||
      !Array.isArray(edges) ||
      !edges.every(
        (e) =>
          validateId(e.edgeId) &&
          Number.isSafeInteger(e.count) &&
          Number.isSafeInteger(e.revision) &&
          (e.cap === null || Number.isSafeInteger(e.cap)),
      ) ||
      !Array.isArray(links) ||
      !links.every(validateItemLink)
    )
      throw new Error("Invalid item");
    return {
      status,
      depth,
      workType,
      cohort,
      manifestId,
      route,
      revision: counter(row.revision),
      factRef,
      edges,
      links,
    };
  },
);
export const saveItem = declare<
  [string, string, string | null, string, number, string, string | null, string, number, string],
  void
>(
  "callback",
  `insert into public.items_projection values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
 on conflict (project_id,item_id) do update set work_type=excluded.work_type,status=excluded.status,
 cohort=excluded.cohort,manifest_id=excluded.manifest_id,route=excluded.route,revision=excluded.revision,fact_ref=excluded.fact_ref`,
  () => {},
);
export interface WaitForEdge {
  waiter: string;
  waitsOn: string;
}
export const waits = declare<[string], WaitForEdge>(
  "callback",
  "select to_item,from_item from public.item_links where project_id=$1 and kind='blocks'",
  ({ to_item: waiter, from_item: waitsOn }) => {
    if (!validateId(waiter) || !validateId(waitsOn)) throw new Error("Invalid stored wait");
    return { waiter, waitsOn };
  },
);
export const link = declare<[string, string, string, string, string], void>(
  "callback",
  "insert into public.item_links values ($1,$2,$3,$4,$5)",
  () => {},
);
export const takeEdge = declare<[string, string, string, number | null, number], number>(
  "callback",
  `insert into public.edge_counter_projection values ($1,$2,$3,1,$4,$5)
 on conflict (project_id,item_id,edge_id) do update set taken=edge_counter_projection.taken+1,cap=excluded.cap,revision=excluded.revision returning taken`,
  (row) => counter(row.taken),
);
export const usedTraversal = declare<[string, string], boolean>(
  "callback",
  "select 1 from public.stage_outputs where item_id=$1 and traversal_id=$2 limit 1",
  () => true,
);
export const saveOutput = declare<[string, string, string, string, string, string | null], boolean>(
  "callback",
  `insert into public.stage_outputs values ($1,$2,$3,$4,$5,$6) on conflict do nothing returning true`,
  () => true,
);
export const matchingOutput = declare<[string, string, string, string, string | null], boolean>(
  "callback",
  "select 1 from public.stage_outputs where item_id=$1 and traversal_id=$2 and output_id=$3 and output_ref=$4 and head_revision is not distinct from $5",
  () => true,
);

interface Output {
  outputId: string;
  outputRef: string;
  traversalId: string;
  headRevision: string | null;
}
export const outputs = declare<[string], Output>(
  "callback",
  `
 select latest.output_id,latest.output_ref,latest.traversal_id,latest.head_revision from (
 select distinct on (o.output_id) i.project_id,o.output_id,o.output_ref,o.traversal_id,o.head_revision
 from public.items_projection i
 cross join lateral jsonb_array_elements(i.route) with ordinality r(step,seq)
 join public.stage_outputs o on o.project_id=i.project_id and o.item_id=i.item_id and o.traversal_id=r.step->>'traversalId'
 where i.item_id=$1 order by o.output_id,r.seq desc
 ) latest join public.visible_artifacts a on a.project_id=latest.project_id and a.id=latest.output_ref order by latest.output_id`,
  (row) => {
    const { output_id: outputId, output_ref: outputRef, traversal_id: traversalId, head_revision: headRevision } = row;
    if (
      !validateId(outputId) ||
      !validateId(outputRef) ||
      !validateId(traversalId) ||
      (headRevision !== null && !validateId(headRevision))
    )
      throw new Error("Invalid output");
    return { outputId, outputRef, traversalId, headRevision };
  },
);
