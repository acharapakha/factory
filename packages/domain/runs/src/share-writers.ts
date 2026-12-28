// Pure order of the profiles that can write a ticket.

export interface OpenTicket {
  readonly itemId: string;
  /** Who writes it. Undefined until its first writer has started. */
  readonly provider: string | undefined;
}

export interface WriterFacts {
  readonly itemId: string;
  /** The open tickets that need a writer, the oldest start first. */
  readonly open: readonly OpenTicket[];
  /** The providers that already changed this ticket. */
  readonly wrote: readonly string[];
  readonly providerOf: (profileId: string) => string | undefined;
  /** Whether the profile could start now. */
  readonly free: (profileId: string) => boolean;
  /** The percentage of its quota that the profile's account has left. */
  readonly remaining: (profileId: string) => number;
}

/**
 * Whoever wrote the ticket also corrects it. Otherwise the provider with the fewest open tickets writes, and at equal
 * numbers the one with more quota left. Then the list's own order decides.
 */
export function orderWriters(chain: readonly string[], facts: WriterFacts): string[] {
  const { itemId, open, wrote, providerOf, free, remaining } = facts;
  const shared = (writers: readonly (string | undefined)[]) => {
    const count = (id: string) => writers.filter((provider) => provider === providerOf(id)).length;
    return chain.toSorted((a, b) => count(a) - count(b) || remaining(b) - remaining(a));
  };
  // Tickets that start together see no writer of each other. Each one gives those before it their place first, and
  // that place depends only on what is before it. So it stays the same when a later ticket is the first to have a writer.
  const own = open.findIndex((ticket) => ticket.itemId === itemId);
  const before: (string | undefined)[] = [];
  for (const { provider } of open.slice(0, Math.max(own, 0))) {
    const next = provider === undefined ? shared(before).find(free) : undefined;
    before.push(next === undefined ? provider : providerOf(next));
  }
  const after = open.slice(own + 1).map(({ provider }) => provider);
  const other = (id: string) => Number(!wrote.includes(providerOf(id) ?? ""));
  return shared([...before, ...after]).sort((a, b) => other(a) - other(b));
}
