import { readdirSync, writeFileSync } from "node:fs";
import type { listOwn } from "@acharapakha/factory-platform/own";

// Keep the real worktree, approvals and digest checks. Only Git's index and history are synthetic.
export const git: NonNullable<Parameters<typeof listOwn>[1]> = async (root, args) => {
  if (args[0] === "init") writeFileSync(`${root}/.git/HEAD`, "ref: refs/heads/main");
  const scope = args.slice(args.indexOf("--") + 1);
  const files = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile() && !file.parentPath.startsWith(`${root}/.git`))
    .map((file) => `${file.parentPath}/${file.name}`.slice(root.length + 1))
    .filter((file) => !args.includes("--") || !scope.length || scope.includes(file.split("/")[0] ?? ""));
  const id = "a".repeat(40);
  const stdout =
    args[0] === "diff-tree" && args.includes(":(icase)accepted.yaml")
      ? "change"
      : args[0] === "log"
        ? [id, "1000", "Change"].join("\0")
        : args[0] === "rev-parse"
          ? id
          : args[0] === "ls-files"
            ? files.map((file) => `${(args.includes("--stage") ? "100644 " : "") + file}\0`).join("")
            : "";
  return { code: 0, stdout, bytes: Buffer.from(stdout) };
};
