import { canonicalJson } from "@acharapakha/factory-contracts/sdk";
import type { Client } from "./commands.ts";
import { digest } from "./receipt-store.ts";

type Approval = Awaited<ReturnType<Client["getApproval"]>>;
type Mark = Awaited<ReturnType<Client["getApprovalMark"]>>;

/** What the evidence of an approval names when no rule found anything. */
const EMPTY_MARK = digest('{"hits":[]}');

/** Not critical is only what the approval's own evidence says, too. Any answer that doesn't fit together is `unknown`. */
export function criticalOf({ scope, bundle }: Approval, read: Mark | null) {
  const hits = read?.scopeDigest === scope.scopeDigest ? read.mark?.hits : undefined;
  const [named, ...others] = bundle.items.filter(({ ref }) => ref.kind === "critical_mark");
  if (
    read?.state === "critical" &&
    hits?.length &&
    !others.length &&
    named?.digest === digest(canonicalJson({ hits: hits.map((hit) => ({ ...hit })) }))
  )
    return { state: "critical", hits } as const;
  const empty = hits?.length === 0 && named?.digest === EMPTY_MARK && others.length === 0;
  return read?.state === "not_critical" && empty
    ? ({ state: "not_critical", hits } as const)
    : ({ state: "unknown" } as const);
}

/** Why `--unless-critical` approves nothing here, if so. */
export function criticalRefusal({ state }: ReturnType<typeof criticalOf>) {
  if (state === "not_critical") return undefined;
  return { status: "refused", code: state === "critical" ? "approval_critical" : "approval_critical_unknown" } as const;
}

/** Catch a stale or mistyped list before submitting. Only the service decides who may approve. */
export function checkedRefusal(mark: ReturnType<typeof criticalOf>, checked: string[]) {
  const rules = new Set(mark.hits?.map(({ rule }) => rule));
  if (mark.state === "critical" && rules.size === checked.length && checked.every((rule) => rules.delete(rule))) return;
  return {
    status: "refused",
    code: mark.state === "unknown" ? "approval_critical_unknown" : "approval_checks_differ",
  } as const;
}
