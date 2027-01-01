/** Reasons for correcting a change in the normal delivery flow. */
export function isRoutineReturn(reason: string): boolean {
  const [code] = reason.split(":", 1);
  return (
    code === "sent_back" ||
    code === "review_objection" ||
    code === "review_objected" ||
    code === "plan_review_objected" ||
    code === "ci_failed"
  );
}
