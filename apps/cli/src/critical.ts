import type { Client } from "./commands.ts";
import { digest } from "./receipt-store.ts";

type Approval = Awaited<ReturnType<Client["getApproval"]>>;
type Mark = Awaited<ReturnType<Client["getApprovalMark"]>>;

/** What the evidence of an approval names when no rule found anything. */
const EMPTY_MARK = digest('{"hits":[]}');

/** Not critical is only what the approval's own evidence says, too. Any answer that doesn't fit together is `unknown`. */
export function criticalOf({ scope, bundle }: Approval, read: Mark | null) {
  const hits = read?.scopeDigest === scope.scopeDigest ? read.mark?.hits : undefined;
  if (read?.state === "critical" && hits?.length) return { state: "critical", hits } as const;
  const [named, ...others] = bundle.items.filter(({ ref }) => ref.kind === "critical_mark");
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
