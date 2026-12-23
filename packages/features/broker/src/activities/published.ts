/** One place in a change that names the ticket it was made for. `name` is the commit, the file, or the text itself. */
export interface TicketPlace {
  readonly place: "title" | "text" | "branch" | "commit message" | "file name" | "file";
  readonly name: string;
}
/** What the push makes public besides the files. The approval covers it as part of the source. */
export interface PublishedChange {
  readonly commits: readonly {
    readonly id: string;
    readonly message: string;
    /** The message in the encoding that the commit declares, when that reads differently. Null when nobody here can read it. */
    readonly declared?: { readonly encoding: string; readonly text: string | null };
  }[];
  /** Empty when the search found nothing. */
  readonly ticketNamed: readonly TicketPlace[];
}

/** What was read from the commits of the change. */
interface PublishedTexts {
  readonly commits: PublishedChange["commits"];
  /** Every file that a commit added, changed or removed. */
  readonly names: readonly string[];
  readonly added: readonly { readonly path: string; readonly text: string }[];
}
interface Ticket {
  /** The code that people use, such as `EX-12`. A ticket's address in the tracker contains it. */
  readonly identifier: string;
  /** The tracker's own ID. An address can carry it instead of the code. */
  readonly id: string;
}

/**
 * What a push publishes, with every place that names the ticket. The search is for the exact code or ID, in either
 * case, and not for the ticket's words: only the owner can judge those. A code is not found in a longer word.
 */
export function publishedChange(
  { commits, names, added }: PublishedTexts,
  { identifier, id }: Ticket,
  { title, body, branch }: Readonly<Record<"title" | "body" | "branch", string>>,
): PublishedChange {
  const exact = [identifier, id].map((value) => value.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"));
  const ticket = new RegExp(`(?<![\\p{L}\\p{N}])(?:${exact.join("|")})(?![\\p{L}\\p{N}])`, "iu");
  const found = (place: TicketPlace["place"], name: string, text: string) =>
    ticket.test(text) ? [{ place, name }] : [];
  return {
    commits,
    ticketNamed: [
      ...found("title", title, title),
      ...found("text", title, body),
      ...found("branch", branch, branch),
      ...commits.flatMap((commit) =>
        found("commit message", commit.id, `${commit.message}\n${commit.declared?.text ?? ""}`),
      ),
      ...names.flatMap((name) => found("file name", name, name)),
      ...added.flatMap(({ path, text }) => found("file", path, text)),
    ],
  };
}
