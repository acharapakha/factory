// Which lines of a request the owner has to know before a decision. Pure, so that a test can hold it against the lines
// that the factory writes.

/**
 * The lines that only tell what the change is and does. The second part names the lines below one of them, which are
 * indented. Whatever isn't here is a warning, so a new line of the factory is never missed. Text from others is always
 * in quotes and on one line. It can't begin a line, so it can't pass for a harmless one or for a warning.
 */
const HARMLESS: readonly (readonly [RegExp, RegExp?])[] = [
  [/^(If that must not happen, reject this change\. )?It would also:$/],
  [/^push a change and merge it\. First what the change says about itself, then what would be done\.$/],
  [/^Pull request (title|text): "/],
  // A message whose own encoding can't be read has no quoted text at its end.
  [
    /^Commits: \d+, published with these messages:$/,
    /^ {2}[0-9a-f]{12} "|^ {4}declared as "([^"\\]|\\.)*"( \[cut: [^\]]*\])?: "/,
  ],
  [/^Files changed: \d+$/, /^ {2}\w+ "/],
  [
    /^Workflow jobs that each step can start, as the workflow files say, also after another workflow's run\. Jobs that start in any other way are not looked for:$/,
    /^ {2}The (push|pull request|merge):( none\.)?$|^ {2}The push(, the pull request)? and the (pull request|merge):$|^ {2}The pull request and the merge:$|^ {4}"/,
  ],
  [/^Do these steps, each at most once:$/],
  [/^1\. Push commit |^2\. (Open a|Update) pull request |^3\. Merge it into /],
  [/^Checks before the merge: /],
  [/^The ticket's code and address were searched for in all of this and in every added line, and not found\.$/],
  [/^No fixed rule calls this change critical\. /],
];
/** The page says this in a box of its own, with the reasons. */
const CRITICAL = /^MAKE A CRITICAL CHANGE\. /;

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

/** How many files the request says that it changes. Undefined when it doesn't say. */
export function filesNamed(lines: readonly string[]): number | undefined {
  const count = lines.flatMap((line) => /^Files changed: (\d+)$/.exec(line)?.[1] ?? [])[0];
  return count === undefined ? undefined : Number(count);
}
