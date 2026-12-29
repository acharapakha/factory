const GENERATED =
  /(^|\/)(generated\/|[^/]*\.generated\.[^/]*$|[^/]*\.lock$|pnpm-lock\.yaml$|package-lock\.json$|[^/]*\.snap$)/;
const TESTS = /(^|\/)(tests?\/|[^/]*\.(test|spec)\.[^/]*$)/;

/** Added source lines without tests and generated files, and the folders they are in, down to the second level. */
export function changeSize(files: readonly { readonly path: string; readonly additions: number }[]) {
  const source = files.filter(({ path }) => !GENERATED.test(path) && !TESTS.test(path));
  const added = source.reduce((sum, { additions }) => sum + additions, 0);
  const parts = new Set(source.map(({ path }) => path.split("/").slice(0, -1).slice(0, 2).join("/") || "."));
  return { added, parts: [...parts] };
}

/** Whether two reviewers look at the change at once, and not one. */
export function isBigChange(files: Parameters<typeof changeSize>[0]): boolean {
  const { added, parts } = changeSize(files);
  return added > 600 || parts.length >= 3;
}

/** The assignment of the second reviewer of a big change, who judges security and design. */
export const secondReviewer = (first: string) => `${first}-design`;
export const isSecondReviewer = (assignmentId: string) => assignmentId.endsWith("-design");
