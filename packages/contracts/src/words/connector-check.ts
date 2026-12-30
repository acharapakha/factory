const gapNames = new Map([
  ["revisionAuthor", "who wrote a change"],
  ["teamVisibility", "who can see a project"],
  ["audience", "who takes part"],
  ["workflowStates", "other kinds of status than its own"],
  ["queueLabelNames", "labels"],
  ["branchProtection", "which branches are protected"],
  ["hostChecks", "checks from the host"],
  ["mergeQueue", "a merge queue"],
  ["repoVisibility", "who can see the repository"],
]);

export function connectorCheckNotes(kind: string, output: string) {
  const declared =
    kind === "work-source"
      ? Array.from(output.matchAll(/^Declared tracker gaps: ([a-zA-Z, ]+)\.$/gm)).at(-1)?.[1]
      : kind === "code-host"
        ? Array.from(output.matchAll(/^Declared code host gaps: ([a-zA-Z, ]+)\.$/gm)).at(-1)?.[1]
        : undefined;
  return {
    gaps: declared
      ?.split(", ")
      .map((name) => gapNames.get(name) ?? name)
      .join(", "),
    skipped: output.match(/^Not checked: [^\r\n]+\.$/gm)?.at(-1),
  };
}
