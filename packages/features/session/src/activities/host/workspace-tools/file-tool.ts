/** What a file tool is asked to do. The host has checked the shape. Paths come from the model. */
export type FileRequest =
  | { readonly tool: "read_file"; readonly path: string }
  | { readonly tool: "write_file"; readonly path: string; readonly content: string }
  | { readonly tool: "edit_file"; readonly path: string; readonly old_text: string; readonly new_text: string }
  | { readonly tool: "search"; readonly path: string; readonly pattern: string; readonly files?: string };

export type FileProblem =
  | "outside"
  | "missing"
  | "not_a_file"
  | "not_a_folder"
  | "not_text"
  | "too_large"
  | "read_only"
  | "denied"
  | "no_space"
  | "bad_pattern"
  | "text_not_found"
  | "text_not_unique"
  | "failed";

export type FileReply =
  | { readonly ok: true; readonly text: string; readonly cut: boolean }
  | { readonly ok: false; readonly problem: FileProblem };

type FileRoots = { readonly workspace: string; readonly skills: string; readonly osSandboxed: boolean };
/** A request with the limits the program needs. It runs elsewhere and can't see this module. */
export type FileInput = FileRequest & {
  readonly maxFileBytes: number;
  readonly maxSearchBytes: number;
  readonly fileRoots?: FileRoots | undefined;
};

/**
 * The host sends this function's source to Node in the sandbox. It uses nothing from outside its own body.
 *
 * With /proc we check the open descriptor and create new names relative to an open folder.
 */
export async function fileTool(): Promise<void> {
  const fs = await import("node:fs");
  const { spawnSync } = await import("node:child_process");
  const { posix } = await import("node:path");
  const { O_RDONLY, O_RDWR, O_WRONLY, O_CREAT, O_EXCL, O_NOFOLLOW, O_NONBLOCK, O_DIRECTORY } = fs.constants;

  let problem: FileProblem | undefined;
  const refuse = (why: FileProblem): never => {
    problem = why;
    throw new Error(why);
  };
  const codeOf = (error: unknown) =>
    error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : "";
  const isMissing = (error: unknown) => codeOf(error) === "ENOENT";

  const input: FileInput = JSON.parse(fs.readFileSync(0, "utf8"));
  const { workspace = "/workspace", skills = "/etc/factory/skills", osSandboxed } = input.fileRoots ?? {};
  // Without /proc another process can swap a path between check and use. The OS sandbox must then confine us.
  const byName = osSandboxed === true && !fs.existsSync("/proc/self/fd");
  const roots = input.tool === "read_file" || input.tool === "search" ? [workspace, skills] : [workspace];
  const within = (path: string) => roots.some((root) => path === root || path.startsWith(`${root}/`));

  // Without O_NONBLOCK, opening a named pipe would wait for its other end.
  function open(path: string, flags: number) {
    const fd = fs.openSync(path, flags | O_NONBLOCK);
    const handle = `/proc/self/fd/${fd}`;
    const real = byName ? fs.realpathSync(path) : fs.readlinkSync(handle);
    if (!within(real)) return refuse("outside");
    return { fd, at: byName ? real : handle };
  }

  function create(path: string): number {
    const parts = path.slice(workspace.length + 1).split("/");
    const name = parts.pop();
    if (!name) return refuse("not_a_file");
    let folder = open(workspace, O_RDONLY | O_DIRECTORY);
    for (const part of parts) {
      const at = `${folder.at}/${part}`;
      try {
        folder = open(at, O_RDONLY | O_DIRECTORY);
      } catch (error) {
        if (!isMissing(error)) throw error;
        fs.mkdirSync(at);
        folder = open(at, O_RDONLY | O_DIRECTORY | O_NOFOLLOW);
      }
    }
    return fs.openSync(`${folder.at}/${name}`, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW);
  }

  function readText(fd: number): string {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return refuse("not_a_file");
    if (stat.size > input.maxFileBytes) return refuse("too_large");
    const bytes = fs.readFileSync(fd);
    try {
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      return text.includes("\0") ? refuse("not_text") : text;
    } catch {
      return refuse("not_text");
    }
  }

  function replace(fd: number, text: string) {
    if (!fs.fstatSync(fd).isFile()) refuse("not_a_file");
    const bytes = Buffer.from(text);
    if (bytes.length > input.maxFileBytes) refuse("too_large");
    fs.ftruncateSync(fd, 0);
    for (let at = 0; at < bytes.length; ) at += fs.writeSync(fd, bytes, at, bytes.length - at, at);
  }

  function search(path: string, pattern: string, files: string | undefined): FileReply {
    const folder = open(path, O_RDONLY);
    if (!fs.fstatSync(folder.fd).isDirectory()) return refuse("not_a_folder");
    const grep = (args: readonly string[]) =>
      spawnSync("grep", ["-E", ...args], {
        cwd: folder.at,
        maxBuffer: input.maxSearchBytes,
        stdio: ["ignore", "pipe", "ignore"],
      });
    if (grep(["-e", pattern, "/dev/null"]).status === 2) return refuse("bad_pattern");
    const skipped = ["--exclude-dir=.git", "--exclude-dir=node_modules"];
    const only = files === undefined ? [] : [`--include=${files}`];
    const found = grep(["-rnIs", ...skipped, ...only, "-e", pattern, "--", "."]);
    if (found.error && codeOf(found.error) !== "ENOBUFS") return refuse("failed");
    const text = found.stdout.toString();
    // Half a line could hold half of a protected value, which the host's scan would not know.
    // At the size limit grep can also end by itself before the signal comes, so either one means a part.
    if (found.error || found.signal !== null)
      return { ok: true, text: text.slice(0, text.lastIndexOf("\n") + 1), cut: true };
    // 0 is a match and 1 is none. Anything else means that a file or folder could not be searched.
    return { ok: true, text, cut: found.status !== 0 && found.status !== 1 };
  }

  function answer(): FileReply {
    if (!roots.every(posix.isAbsolute) || input.path.includes("\0")) return refuse("outside");
    const path = posix.resolve(workspace, input.path);
    if (!within(path)) return refuse("outside");
    const done: FileReply = { ok: true, text: "", cut: false };
    switch (input.tool) {
      case "read_file":
        return { ok: true, text: readText(open(path, O_RDONLY).fd), cut: false };
      case "write_file": {
        let fd: number;
        try {
          fd = open(path, O_RDWR).fd;
        } catch (error) {
          if (!isMissing(error)) throw error;
          fd = create(path);
        }
        replace(fd, input.content);
        return done;
      }
      case "edit_file": {
        const { fd } = open(path, O_RDWR);
        const text = readText(fd);
        const at = text.indexOf(input.old_text);
        if (at < 0) return refuse("text_not_found");
        if (text.indexOf(input.old_text, at + 1) >= 0) return refuse("text_not_unique");
        replace(fd, text.slice(0, at) + input.new_text + text.slice(at + input.old_text.length));
        return done;
      }
      case "search":
        return search(path, input.pattern, input.files);
    }
  }

  const problems: Readonly<Record<string, FileProblem>> = {
    ENOENT: "missing",
    ENOTDIR: "not_a_folder",
    // A link that leads nowhere, or in a circle.
    EEXIST: "outside",
    ELOOP: "outside",
    EISDIR: "not_a_file",
    // The other end of a named pipe or socket.
    ENXIO: "not_a_file",
    EROFS: "read_only",
    EACCES: "denied",
    EPERM: "denied",
    ENOSPC: "no_space",
    EDQUOT: "no_space",
  };
  let reply: FileReply;
  try {
    reply = answer();
  } catch (error) {
    reply = { ok: false, problem: problem ?? problems[codeOf(error)] ?? "failed" };
  }
  process.stdout.write(JSON.stringify(reply));
}
