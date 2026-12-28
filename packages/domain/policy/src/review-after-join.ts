import type { ChangeSummary, ReviewAnswer } from "@acharapakha/factory-contracts";

type Fields = Readonly<Record<string, unknown>>;
const fields = (value: unknown): value is Fields => typeof value === "object" && value !== null;

/** The records are read by item. Numbers span passes and neither gaps nor storage order tell which join came last. */
export function latestJoin(records: readonly unknown[], traversalId: string | undefined) {
  const seen = new Set<number>();
  let latest: { number: number; itemId: unknown; head: unknown; joined: unknown } | null = null;
  for (const body of records) {
    if (!fields(body) || !fields(body.request) || !fields(body.result)) return "unreadable";
    if (body.result.variant !== "joined" || body.request.traversalId !== traversalId) continue;
    const { number, itemId } = body.request;
    if (typeof number !== "number" || !Number.isSafeInteger(number) || number < 1 || seen.has(number))
      return "unreadable";
    seen.add(number);
    if (!latest || number > latest.number)
      latest = { number, itemId, head: body.result.headRevision, joined: body.joined };
  }
  return latest;
}

/** Only an unchanged diff on the factory's newest join can keep the review of the writer's commit. */
export function reviewAfterJoin(
  records: readonly unknown[],
  { itemId, traversalId }: { itemId?: string; traversalId?: string },
  { headRevision, diffDigest }: Pick<ChangeSummary, "headRevision" | "diffDigest">,
  answer: ReviewAnswer,
): boolean {
  if (!itemId || !traversalId || answer.answer !== "approve" || answer.diffDigest !== diffDigest) return false;
  const latest = latestJoin(records, traversalId);
  if (!latest || latest === "unreadable" || latest.itemId !== itemId || latest.head !== headRevision) return false;
  const { joined } = latest;
  return (
    fields(joined) &&
    joined.headRevision === headRevision &&
    joined.from === answer.headRevision &&
    joined.apart === true
  );
}
