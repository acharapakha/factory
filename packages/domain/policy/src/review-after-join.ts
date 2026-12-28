import type { ChangeSummary, ReviewAnswer } from "@acharapakha/factory-contracts";

type Fields = Readonly<Record<string, unknown>>;
const fields = (value: unknown): value is Fields => typeof value === "object" && value !== null;

type Route = readonly { stageId: string; traversalId: string }[];

/** A return trims the route up to the stage it repeats. Only a new writer replaces this visit. */
export function joinWriter(route: Route) {
  return route.findLast(({ stageId }) => stageId !== "review" && stageId !== "ship")?.traversalId;
}

/** Older joins name only a ship visit. A new one also names the writer, even if a correction repeated a commit. */
export function latestJoin(records: readonly unknown[], traversalId: string | undefined, route: Route = []) {
  const writer = joinWriter(route);
  const seen = new Set<number>();
  let latest: { number: number; itemId: unknown; head: unknown; joined: Fields; body: Fields } | null = null;
  let from: string | undefined;
  const heads = new Set<string>();
  for (const body of records) {
    if (!fields(body) || !fields(body.request) || !fields(body.result)) return "unreadable";
    if (body.result.variant !== "joined") continue;
    const { number, itemId } = body.request;
    if (
      body.writerTraversalId === undefined
        ? body.request.traversalId !== traversalId
        : body.writerTraversalId !== writer
    )
      continue;
    const { joined } = body;
    if (
      !fields(joined) ||
      typeof joined.from !== "string" ||
      (latest && itemId !== latest.itemId) ||
      (from !== undefined && joined.from !== from) ||
      typeof number !== "number" ||
      !Number.isSafeInteger(number) ||
      number < 1 ||
      seen.has(number)
    )
      return "unreadable";
    seen.add(number);
    from = joined.from;
    if (typeof joined.headRevision === "string" && body.result.headRevision === joined.headRevision)
      heads.add(joined.headRevision);
    if (!latest || number > latest.number) latest = { number, itemId, head: body.result.headRevision, joined, body };
  }
  if (!latest) return null;
  const { itemId, head, joined } = latest;
  return {
    ...latest,
    /** The displaced review read the writer's commit or an earlier join of that same change. */
    replaces(item: string | undefined, change: string, reviewed: string) {
      return (
        !!item &&
        itemId === item &&
        head === change &&
        joined.headRevision === change &&
        reviewed !== change &&
        (joined.from === reviewed || heads.has(reviewed))
      );
    },
  };
}

/** Only an unchanged diff with a path comparison against this very review can keep its approval. */
export function reviewAfterJoin(
  records: readonly unknown[],
  { itemId, traversalId }: { itemId?: string; traversalId?: string },
  { headRevision, diffDigest }: Pick<ChangeSummary, "headRevision" | "diffDigest">,
  answer: ReviewAnswer,
  route?: Route,
): boolean {
  if (!itemId || !traversalId || answer.answer !== "approve" || answer.diffDigest !== diffDigest) return false;
  const latest = latestJoin(records, traversalId, route);
  if (!latest || latest === "unreadable") return false;
  return latest.replaces(itemId, headRevision, answer.headRevision) && latest.joined.apart === answer.headRevision;
}
