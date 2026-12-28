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
  type Tickets = ReadonlyMap<string | undefined, number>;
  const add = (tickets: Tickets, provider: string | undefined, by = 1): Tickets =>
    new Map(tickets).set(provider, (tickets.get(provider) ?? 0) + by);
  const shared = (tickets: Tickets) => {
    const count = (id: string) => tickets.get(providerOf(id)) ?? 0;
    return chain.toSorted((a, b) => count(a) - count(b) || remaining(b) - remaining(a));
  };
  // Tickets that start together see no writer of each other. So each one gives them all their place, as if they had
  // started one after the other, and takes its own. A later ticket counts only if its writer isn't the expected one.
  const own = open.findIndex((ticket) => ticket.itemId === itemId);
  let placed: Tickets = new Map();
  let mine = placed;
  for (const [index, { provider }] of open.entries()) {
    const next = shared(placed).find(free);
    const expected = next && providerOf(next);
    if (index < own || own < 0) mine = add(mine, provider ?? expected);
    else if (index > own && provider !== undefined) mine = add(add(mine, provider), expected, -1);
    // From its own place on it follows what was expected. The difference is in `mine` already.
    placed = add(placed, own >= 0 && index >= own ? expected : (provider ?? expected));
  }
  const other = (id: string) => Number(!wrote.includes(providerOf(id) ?? ""));
  return shared(mine).sort((a, b) => other(a) - other(b));
}
