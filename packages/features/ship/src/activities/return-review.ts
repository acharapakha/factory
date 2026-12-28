import type { Digest, ReviewReturn, ReviewReturnRequest } from "@acharapakha/factory-contracts";
import { reviewFinding } from "./review-findings.ts";

interface Review {
  headRevision: string;
  diffDigest: Digest;
  answer: unknown;
  /** Null withholds a finding. A temporary failure throws so the request stays open. */
  record(text: string): Promise<ReviewReturn | null>;
}

export interface ReviewReturns {
  prior(request: ReviewReturnRequest): Promise<ReviewReturn | null>;
  prepare(request: ReviewReturnRequest): Promise<Review | null>;
  decline(request: ReviewReturnRequest): Promise<ReviewReturn>;
}

export async function returnReview(reviews: ReviewReturns, request: ReviewReturnRequest): Promise<ReviewReturn> {
  const prior = await reviews.prior(request);
  if (prior) return prior;
  const review = await reviews.prepare(request);
  if (!review) return reviews.decline(request);
  const text = reviewFinding(review.answer, review);
  if (text === null) return reviews.decline(request);
  return (await review.record(text)) ?? reviews.decline(request);
}
