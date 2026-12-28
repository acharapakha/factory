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

// Nobody's home: the stand-ins of the public text check, and accounts that images and CI machines come with.
const STAND_INS = new Set([
  "a",
  "agent",
  "other",
  "sandbox",
  "some",
  "task",
  "x",
  "node",
  "runner",
  "ubuntu",
  "user",
  "app",
  "circleci",
  "vscode",
  "you",
  "me",
  "name",
  "username",
]);
function standIn(name: string) {
  let end = name.length;
  while (end && " .,;'`)".includes(name.charAt(end - 1))) end--;
  return STAND_INS.has(name.slice(0, end).toLowerCase());
}

const literal = (value: string) => value.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

function workerHome(home: string) {
  const match = /(?:^|[\\/])(Users|home)[\\/]([^\\/]+)[\\/]*$/i.exec(home);
  if (!match?.[2] || standIn(match[2])) return;
  const name = literal(match[2]);
  // A folder named after a path writes the dots as dashes too.
  return new RegExp(String.raw`${match[1]}(?:[/-]+${name}|-+${name.replaceAll("\\.", "-")})(?![\p{L}\p{N}])`, "iu");
}

const ESCAPE = String.fromCharCode(27);
const colour = new RegExp(String.raw`(?:${ESCAPE}\[|\u009b)[0-9;:]*[mK]`, "gu");
// A page or a source file isn't a person. Any other ending can belong to a name such as first.last.
const FILE = /\.(?:html?|css|[cm]?[jt]sx?|json|ya?ml|toml|mdx?|txt|py|rb|go|rs|php|vue|svelte|astro|svg|png)$/i;
const looksPersonal = (name: string) => !standIn(name) && !FILE.test(name);

const separated = (text: string) => text.replace(/%(?:25)?(?:2f|5c)|\\/gi, "/").replace(/\/{2,}/g, "/");
// The worker's own home can follow anything. Other homes must start the path, or follow a mounted disk.
// Apart from percent-encoded separators, this misses encoded or compressed text,
// UTF-16, a home with quotes, tags or line breaks inside it, and unusual spellings of other people's homes.
// Author names aren't searched.
function hasHome(text: string, own: RegExp | undefined) {
  const bare = text.replace(colour, "");
  const raw = separated(text);
  if (own?.test(raw) || (bare !== text && own?.test(separated(bare)))) return true;
  const plain = bare === text ? raw : separated(text.replace(colour, " "));
  if (!/\/(?:Users|home)\//i.test(plain)) return false;
  for (const [, name = ""] of plain.matchAll(
    /(?<![\p{L}\p{N}])(?:[A-Z]:|\/(?:Volumes|media\/[^/\s]+)\/[^/\r\n]{1,100})\/(?:Users|home)\/([\p{L}\p{N}_][^/:*?"<>|\r\n]*)/giu,
  )) {
    if (looksPersonal(name)) return true;
  }
  for (const { 0: path, index } of plain.matchAll(/[\p{L}\p{N}_.~/-]+/gu)) {
    const name =
      /^(?:-[A-Za-z])?(?:\/(?:mnt|Volumes)\/[^/]+|\/media\/[^/]+\/[^/]+|\/var|\/System\/Volumes\/Data)?\/(?:Users|home)\/([\p{L}\p{N}_][\p{L}\p{N}._-]*)/u.exec(
        path,
      )?.[1];
    if (name && looksPersonal(name) && !/https?:$/i.test(plain.slice(Math.max(0, index - 6), index))) return true;
  }
  return false;
}

/**
 * What a push publishes, with every place that names a private path or the ticket. Search for the code or ID in either
 * case, and not for the ticket's words: only the owner can judge those. A code is not found in a longer word.
 */
export function publishedChange(
  { commits, names, added }: PublishedTexts,
  { identifier, id }: Ticket,
  { title, body, branch }: Readonly<Record<"title" | "body" | "branch", string>>,
  home = "",
): PublishedChange {
  const own = workerHome(home);
  const exact = [identifier, id].map(literal);
  const ticket = new RegExp(`(?<![\\p{L}\\p{N}])(?:${exact.join("|")})(?![\\p{L}\\p{N}])`, "iu");
  const ticketNamed: TicketPlace[] = [];
  const privatePaths: PrivatePath[] = [];
  function search(place: TicketPlace["place"], name: string, text: string) {
    if (ticket.test(text)) ticketNamed.push({ place, name: hasHome(name, own) ? "[withheld]" : name });
    if (!hasHome(text, own)) return;
    const safe = place === "commit message" || (place === "file" && !hasHome(name, own));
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
