// Which lines of a request the owner has to know before a decision. Pure, so that a test can hold it against the lines
// that the factory writes.

/**
 * The lines that only tell what the change is and does. The second part names the lines below one of them, which are
 * indented. Whatever isn't here is a warning, so a new line of the factory is never missed. Text from others is always
 * in quotes and on one line. It can't begin a line, so it can't pass for a harmless one or for a warning.
 */
export const HARMLESS: readonly (readonly [RegExp, RegExp?])[] = [
  [/^(If that must not happen, reject this change\. )?It would also:$/],
  [/^Specifically, it would:$/],
  [/^push a change and merge it\. First what the change says about itself, then what would be done\.$/],
  [/^push a change and (open a pull request|update pull request #[1-9]\d*)\. The merge needs a separate approval\.$/],
  [/^merge the open pull request #[1-9]\d* of [A-Za-z0-9-]+\/[A-Za-z0-9._-]+ at commit [0-9a-f]{40}([0-9a-f]{24})?\.$/],
  [/^Pull request (title|text): "/],
  // A message whose own encoding can't be read has no quoted text at its end.
  [
    /^Commits: \d+, published with these messages:$/,
    /^ {2}[0-9a-f]{12} "|^ {4}declared as "([^"\\]|\\.)*"( \[cut: [^\]]*\])?: "/,
  ],
  [/^Files changed: \d+$/, /^ {2}\w+ "/],
  [
    /^Jobs each step can start directly and workflows that may start after them:$/,
    /^ {2}The (push|pull request|merge):( none\.)?$|^ {4}"|^ {4}Workflow ".*" in ".*" may start after another workflow runs\.$/,
  ],
  [/^Do these steps, each at most once:$/],
  [
    /^1\. Merge pull request #[1-9]\d* into "([^"\\]|\\.)+" at [0-9a-f]{40}([0-9a-f]{24})? \(method: (merge|squash)\)\.$/,
  ],
  [/^1\. Push commit |^2\. (Open a|Update) pull request |^3\. Merge it into /],
  [/^Checks before the merge: /],
  // Good news among the warnings teaches to skip them. Every other state of the checks is one.
  [/^Checks now: passed\.$/],
  [/^The ticket's code and address were searched for in all of this and in every added line, and not found\.$/],
  [/^Nothing here needs you$/],
  [/^No open decision was found\. It waits for your approval because no program may approve here now\.$/],
  [/^No fixed rule calls this change critical\. /],
];
/** The page says this in a box of its own, with the reasons. */
export const CRITICAL = /^MAKE A CRITICAL CHANGE\. /;

/** For each line, whether it is a warning. Lines below a warning belong to it. */
export function warningsIn(lines: readonly string[], saidCritical: boolean): readonly boolean[] {
  let below: (line: string) => boolean = () => true;
  return lines.map((line) => {
    if (line.startsWith(" ")) return below(line);
    const critical = saidCritical && CRITICAL.test(line);
    const known = HARMLESS.find(([head]) => head.test(line));
    const inner = known?.[1];
    below = (each) => !critical && !inner?.test(each);
    return !critical && !known;
  });
}

/** The line in which the request says how many files it changes. */
export const FILES = /^Files changed: (\d+)$/;

/** How many files the request says that it changes. Undefined when it doesn't say. */
export function filesNamed(lines: readonly string[]): number | undefined {
  const count = lines.flatMap((line) => FILES.exec(line)?.[1] ?? [])[0];
  return count === undefined ? undefined : Number(count);
}

/** A warning when the request doesn't say how many files its change has, or says another number. */
export function fileCountPoint(lines: readonly string[], fileCount: number): string | undefined {
  const named = filesNamed(lines);
  if (named === fileCount) return;
  const says = named === undefined ? "doesn't say how many files it changes" : `speaks of ${named} changed files`;
  return `The request ${says}, and the change has ${fileCount}. Don't approve it before you know why.`;
}
