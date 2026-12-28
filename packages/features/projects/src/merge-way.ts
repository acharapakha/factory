// The line of a project file that says who merges a pull request.
import { mapping } from "./project-yaml.ts";

const ways = ["direct", "queue", "external"] as const;

/** `external`: the factory publishes, corrects and watches the pull request, and never merges or queues it. */
export type MergeWay = (typeof ways)[number];

/** The way that the file chooses. Empty without the line. Undefined when the value is none of the three. */
export function mergeWayOf(input: unknown): { merge?: MergeWay } | undefined {
  if (!mapping(input)) return undefined;
  const { merge } = input;
  if (merge === undefined) return {};
  const way = ways.find((name) => name === merge);
  return way && { merge: way };
}
