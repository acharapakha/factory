import { isAbsolute } from "node:path";
import { GIT_OBJECT_ID, type WorkflowFileSnapshot } from "@acharapakha/factory-ports/code-host";
import { objectStore } from "./git.ts";
import type { gitRunner } from "./git-runner.ts";
import { openObjects, storedObjects } from "./published.ts";

/** `undefined`: the copy can't tell, now or later. `null`: this read failed, which says nothing about the commit. */
export type MirrorWorkflows = readonly WorkflowFileSnapshot[] | null | undefined;

/** The workflow files of a commit as the local copy has them. The commit's ID covers them, so GitHub gets the same. */
export async function mirrorWorkflows(
  runner: ReturnType<typeof gitRunner>,
  mirrorPath: string,
  commitSha: string,
): Promise<MirrorWorkflows> {
  if (!GIT_OBJECT_ID.test(commitSha) || !isAbsolute(mirrorPath) || mirrorPath.includes("\0")) return;
  const objects = await objectStore(mirrorPath);
  if (!objects) return;
  try {
    return await runner.run(async (execute) => {
      const { whole } = await openObjects(execute, objects, commitSha);
      const list = async (tree: string) =>
        (await whole(["ls-tree", "-z", tree]))
          .toString("utf8")
          .split("\0")
          .slice(0, -1)
          .map((line) => {
            const [, type, id, name] = /^\d+ (\w+) (\w+)\t(.+)$/s.exec(line) ?? [];
            if (!type || !id || !name) throw new Error("Unknown tree");
            return { type, id, name };
          });
      let entries = await list(`${commitSha}^{commit}`);
      for (const directory of [".github", "workflows"]) {
        const child = entries.find(({ name }) => name === directory);
        if (!child) return [];
        // A link, for example. What GitHub makes of it is not known here.
        if (child.type !== "tree") return;
        entries = await list(child.id);
      }
      const files = entries.filter(({ type, name }) => type === "blob" && /\.ya?ml$/i.test(name));
      if (files.length === 0) return [];
      const ids = files.map(({ id }) => id);
      const contents = storedObjects(
        await whole(["cat-file", "--batch"], ids.map((id) => `${id}\n`).join("")),
        ids,
        "blob",
      );
      return files.map(({ name }, index) => ({
        path: `.github/workflows/${name}`,
        content: contents[index]?.toString("utf8") ?? "",
      }));
    });
  } catch {
    return null;
  }
}
