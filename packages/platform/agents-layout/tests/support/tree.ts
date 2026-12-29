// Temporary repo trees for the layout tests. Every tree starts valid; a test breaks one thing.

import { afterAll } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

export interface Tree {
  /** The repo root under test. A sibling folder, `outside`, is beside it. */
  readonly root: string;
  readonly outside: string;
  file(path: string, content?: string): void;
  dir(path: string): void;
  link(path: string, target: string): void;
}

export function skillMd(name: string): string {
  return `---\nname: ${name}\ndescription: A skill used by the tests.\n---\n\n# ${name}\n`;
}

/** An empty repo root, with nothing in it. */
export function emptyTree(): Tree {
  const parent = mkdtempSync(join(tmpdir(), "agents-layout-"));
  made.push(parent);
  const root = join(parent, "repo");
  const outside = join(parent, "outside");
  mkdirSync(root);
  mkdirSync(outside);
  return {
    root,
    outside,
    file(path, content = "x\n") {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    },
    dir(path) {
      mkdirSync(join(root, path), { recursive: true });
    },
    link(path, target) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      symlinkSync(target, join(root, path));
    },
  };
}

/** A valid repo: two skills linked from `.claude`, a shared agent file mirrored, and Claude-only files. */
export function validTree(): Tree {
  const tree = emptyTree();
  for (const name of ["tdd", "review"]) {
    tree.file(`.agents/skills/${name}/SKILL.md`, skillMd(name));
    tree.link(`.claude/skills/${name}`, `../../.agents/skills/${name}`);
  }
  tree.file(".agents/skills/tdd/scripts/run.sh");
  tree.file(".agents/agents/reviewer.md");
  tree.link(".claude/agents/reviewer.md", "../../.agents/agents/reviewer.md");
  tree.file(".claude/settings.json", "{}\n");
  tree.file(".claude/hooks/pre.sh");
  tree.file(".claude/CLAUDE.md");
  tree.file(".claude/agents/claude-only.md");
  return tree;
}
