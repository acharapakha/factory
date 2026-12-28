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
  const tickets = new Map<string | undefined, number>();
  const add = (provider: string | undefined) => tickets.set(provider, (tickets.get(provider) ?? 0) + 1);
  const count = (id: string) => tickets.get(providerOf(id)) ?? 0;
  const shared = () => chain.toSorted((a, b) => count(a) - count(b) || remaining(b) - remaining(a));
  for (const ticket of open) if (ticket.itemId !== itemId && ticket.provider !== undefined) add(ticket.provider);
  // Tickets that start together see no writer of each other. Each one gives those before it their place first.
  const own = open.findIndex((ticket) => ticket.itemId === itemId);
  for (const { provider } of open.slice(0, Math.max(own, 0))) {
    const next = provider === undefined ? shared().find(free) : undefined;
    if (next !== undefined) add(providerOf(next));
  }
  const other = (id: string) => Number(!wrote.includes(providerOf(id) ?? ""));
  return shared().sort((a, b) => other(a) - other(b));
}
