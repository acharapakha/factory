export interface MergeRouteRules {
  readonly requiresMergeQueue: boolean | { readonly status: "unknown"; readonly reason: string };
}

export type MergeChoice = "direct" | "queue" | "external";

/** Keep an explicit choice even when it conflicts with the branch rules or they can't be read. */
export function mergeRoute({ requiresMergeQueue }: MergeRouteRules, choice?: MergeChoice) {
  if (typeof requiresMergeQueue !== "boolean") return { route: choice ?? "unknown", fit: "unknown" } as const;
  const expected = requiresMergeQueue ? "queue" : "direct";
  const route = choice ?? expected;
  if (route === "external" || route === expected) return { route, fit: "fits" } as const;
  return { route, fit: requiresMergeQueue ? "queue_required" : "queue_not_required" } as const;
}
