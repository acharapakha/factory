import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import type { workspaceClone } from "@acharapakha/factory-connectors/workspace-clone";

type Execute = NonNullable<Parameters<typeof workspaceClone>[1]>;

export const executeGit: Execute = async (file, args, { env, signal }) => {
  if (file === "setfacl") return { stdout: "" };
  if (file !== "git") throw new Error(`Unexpected program ${file}`);
  signal?.throwIfAborted();
  const directory = args.indexOf("-C");
  const target = args[directory + 1];
  if (
    !target ||
    env.GIT_CONFIG_GLOBAL !== "/dev/null" ||
    env.GIT_CONFIG_NOSYSTEM !== "1" ||
    !args.includes("core.hooksPath=/dev/null") ||
    !args.includes("credential.helper=")
  )
    throw new Error("Missing Git isolation");
  const metadata = join(target, ".git");
  const revision = args.at(-1) ?? "";
  const storage = (root: string, id: string) => join(root, "objects", id.slice(0, 2), id.slice(2));
  function object(id: string) {
    const bytes = inflateSync(readFileSync(storage(metadata, id)));
    return bytes.subarray(bytes.indexOf(0) + 1);
  }
  function entries() {
    const head = readFileSync(join(metadata, "refs/heads/work"), "utf8").trim();
    const tree = object(head).toString().split("\n")[0]?.slice(5) ?? "";
    const bytes = object(tree);
    const entries = [];
    for (let cursor = 0; cursor < bytes.length; ) {
      const end = bytes.indexOf(0, cursor);
      const [mode, name] = bytes.toString("utf8", cursor, end).split(" ");
      if (!name || !mode) throw new Error("Invalid tree fixture");
      cursor = end + 21;
      entries.push({ mode, name, id: bytes.toString("hex", end + 1, cursor) });
    }
    return entries;
  }
  let stdout = "";
  switch (args[directory + 2]) {
    case "init":
      if (!args.includes("--template=") || !args.includes("--initial-branch=work"))
        throw new Error("Unexpected init arguments");
      mkdirSync(join(metadata, "refs/heads"), { recursive: true });
      writeFileSync(join(metadata, "HEAD"), "ref: refs/heads/work\n");
      writeFileSync(join(metadata, "config"), "[core]\nrepositoryformatversion = 0\n");
      break;
    case "ls-remote":
      if (!existsSync(join(revision, ".git"))) throw new Error("Missing repository");
      break;
    case "fetch": {
      const source = join(args.at(-2) ?? "", ".git");
      if (!existsSync(storage(source, revision))) throw Object.assign(new Error(), { stderr: "not our ref" });
      if (!args.includes("--no-write-fetch-head") || !args.includes("--no-recurse-submodules"))
        throw new Error("Unexpected fetch arguments");
      const copy = (id: string) => {
        const path = storage(metadata, id);
        mkdirSync(join(metadata, "objects", id.slice(0, 2)), { recursive: true });
        copyFileSync(storage(source, id), path);
      };
      copy(revision);
      const tree = object(revision).toString().split("\n")[0]?.slice(5) ?? "";
      copy(tree);
      writeFileSync(join(metadata, "refs/heads/work"), revision);
      for (const { mode, id } of entries()) if (mode === "100644") copy(id);
      break;
    }
    case "reset":
      if (readFileSync(join(metadata, "refs/heads/work"), "utf8") !== revision)
        throw new Error("Unexpected checkout revision");
      for (const { mode, name, id } of entries()) if (mode === "100644") writeFileSync(join(target, name), object(id));
      break;
    case "ls-files":
      stdout = args.includes("--stage")
        ? entries()
            .map(({ mode, name, id }) => `${mode} ${id} 0\t${name}\n`)
            .join("")
        : existsSync(join(target, ".gitattributes")) &&
            readFileSync(join(target, ".gitattributes"), "utf8").includes("filter=lfs")
          ? entries()
              .filter(({ name }) => name.endsWith(".bin"))
              .map(({ name }) => `${name}\n`)
              .join("")
          : "";
      break;
    case "status":
      stdout = entries()
        .filter(({ mode, name, id }) => mode === "100644" && !readFileSync(join(target, name)).equals(object(id)))
        .map(({ name }) => ` M ${name}\n`)
        .join("");
      break;
    default:
      throw new Error(`Unexpected Git arguments: ${args.join(" ")}`);
  }
  return { stdout };
};
