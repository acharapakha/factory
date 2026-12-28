/** One place in a change that names the ticket it was made for. `name` is the commit, the file, or the text itself. */
export interface TicketPlace {
  readonly place: "title" | "text" | "branch" | "commit message" | "file name" | "file";
  readonly name: string;
}
type PrivatePath = { readonly place: TicketPlace["place"]; readonly name?: string };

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
  /** Absent on older sources that were never searched. Only a safe file name or commit ID can accompany a place. */
  readonly privatePaths?: readonly PrivatePath[];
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

const literal = (value: string) => value.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

/**
 * What a push publishes, with every place that names a private path or the ticket. Search for the code or ID in either
 * case, and not for the ticket's words: only the owner can judge those. A code is not found in a longer word.
 */
export function publishedChange(
  { commits, names, added }: PublishedTexts,
  { identifier, id }: Ticket,
  { title, body, branch }: Readonly<Record<"title" | "body" | "branch", string>>,
  /** The home folder of whoever runs the worker. Only this exact text is a private path. */
  home: string,
): PublishedChange {
  const exact = [identifier, id].map(literal);
  const ticket = new RegExp(`(?<![\\p{L}\\p{N}])(?:${exact.join("|")})(?![\\p{L}\\p{N}])`, "iu");
  const ticketNamed: TicketPlace[] = [];
  const privatePaths: PrivatePath[] = [];
  function search(place: TicketPlace["place"], name: string, text: string) {
    if (ticket.test(text)) ticketNamed.push({ place, name: name.includes(home) ? "[withheld]" : name });
    if (!text.includes(home)) return;
    const safe = place === "commit message" || (place === "file" && !name.includes(home));
    privatePaths.push(safe ? { place, name } : { place });
  }
  search("title", title, title);
  search("text", title, body);
  search("branch", branch, branch);
  for (const commit of commits)
    search("commit message", commit.id, `${commit.message}\n${commit.declared?.text ?? ""}`);
  for (const name of names) search("file name", name, name);
  for (const { path, text } of added) search("file", path, text);
  return { commits, ticketNamed, privatePaths };
}
