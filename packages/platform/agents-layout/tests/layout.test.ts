import { describe, expect, it } from "bun:test";
import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { type Options, type Rule, verifyAgentsLayout } from "@acharapakha/factory-platform/agents-layout";
import { emptyTree, skillMd, type Tree, validTree } from "./support/tree.ts";

const REPO: Options = { scope: "repo", requireClaudeLinks: true };

function summary(tree: Tree, options: Options = REPO): string[] {
  return verifyAgentsLayout(tree.root, options).findings.map((finding) => `${finding.rule} ${finding.path}`);
}

// Why: every rule must catch its own defect, and only that one, so a finding names the real problem.
const DEFECTS: ReadonlyArray<{ rule: Rule; path: string; break: (tree: Tree) => void }> = [
  {
    rule: "duplicate-real-copy",
    path: ".claude/skills/copy",
    break(tree) {
      tree.file(".claude/skills/copy/SKILL.md", skillMd("copy"));
    },
  },
  {
    rule: "duplicate-real-copy",
    path: ".claude/agents/planner.md",
    break(tree) {
      tree.file(".agents/agents/planner.md");
      tree.file(".claude/agents/planner.md");
    },
  },
  {
    rule: "duplicate-real-copy",
    path: ".claude/skills/synced",
    break(tree) {
      tree.file(".claude/skills/synced/note.md");
    },
  },
  {
    rule: "absolute-symlink",
    path: ".claude/skills/tdd-abs",
    break(tree) {
      tree.link(".claude/skills/tdd-abs", join(tree.root, ".agents/skills/tdd"));
    },
  },
  {
    rule: "symlink-escape",
    path: ".claude/skills/evil",
    break(tree) {
      tree.link(".claude/skills/evil", "../../../outside");
    },
  },
  {
    rule: "symlink-escape",
    path: ".agents/agents/out.md",
    break(tree) {
      tree.link(".agents/agents/out.md", join(tree.outside, "none.md"));
    },
  },
  {
    rule: "broken-symlink",
    path: ".claude/skills/gone",
    break(tree) {
      tree.link(".claude/skills/gone", "../../.agents/skills/gone");
    },
  },
  {
    rule: "broken-symlink",
    path: ".claude/skills/file",
    break(tree) {
      tree.link(".claude/skills/file", "../../.agents/skills/tdd/SKILL.md");
    },
  },
  {
    rule: "missing-symlink",
    path: ".agents/skills/solo",
    break(tree) {
      tree.file(".agents/skills/solo/SKILL.md", skillMd("solo"));
    },
  },
  {
    rule: "missing-skill-md",
    path: ".agents/skills/bare",
    break(tree) {
      tree.dir(".agents/skills/bare");
      tree.link(".claude/skills/bare", "../../.agents/skills/bare");
    },
  },
  {
    rule: "invalid-frontmatter",
    path: ".agents/skills/plain/SKILL.md",
    break(tree) {
      tree.file(".agents/skills/plain/SKILL.md", "# no frontmatter\n");
      tree.link(".claude/skills/plain", "../../.agents/skills/plain");
    },
  },
  {
    rule: "invalid-frontmatter",
    path: ".agents/skills/plain/SKILL.md",
    break(tree) {
      tree.file(".agents/skills/plain/SKILL.md", "---\nname: plain\n---\n");
      tree.link(".claude/skills/plain", "../../.agents/skills/plain");
    },
  },
  {
    rule: "invalid-frontmatter",
    path: ".agents/skills/plain/SKILL.md",
    break(tree) {
      tree.file(".agents/skills/plain/SKILL.md", skillMd("other"));
      tree.link(".claude/skills/plain", "../../.agents/skills/plain");
    },
  },
  {
    rule: "invalid-frontmatter",
    path: ".agents/skills/plain/SKILL.md",
    break(tree) {
      tree.file(".agents/skills/plain/SKILL.md", "---\nname: [unclosed\n---\n");
      tree.link(".claude/skills/plain", "../../.agents/skills/plain");
    },
  },
];

describe("layout", () => {
  // Why: a repo that follows the layout, Claude-only files included, must pass and say what it checked.
  it("a valid tree passes and the report counts what was verified", () => {
    const report = verifyAgentsLayout(validTree().root, REPO);
    expect(report.findings).toStrictEqual([]);
    expect({
      skills: report.skills,
      sharedFiles: report.sharedFiles,
      agents: report.agentsPresent,
      claude: report.claudePresent,
    }).toStrictEqual({ skills: 2, sharedFiles: 1, agents: true, claude: true });
  });

  // Why: a repo with no .agents folder yet is clean, and the report says it found nothing to look at.
  it("a root with neither folder passes and reports both absent", () => {
    const report = verifyAgentsLayout(emptyTree().root, REPO);
    expect(report).toStrictEqual({
      findings: [],
      skills: 0,
      sharedFiles: 0,
      agentsPresent: false,
      claudePresent: false,
    });
  });

  // Why: no root, or a file for a root, means nothing was checked: that must not look like a pass.
  it("a root that is not a directory is refused", () => {
    const tree = emptyTree();
    tree.file("plain");
    expect(() => verifyAgentsLayout(join(tree.root, "missing"), REPO)).toThrow();
    expect(() => verifyAgentsLayout(join(tree.root, "plain"), REPO)).toThrow();
  });

  for (const [index, defect] of DEFECTS.entries()) {
    it(`${defect.rule} is reported alone (case ${index})`, () => {
      const tree = validTree();
      defect.break(tree);
      expect(summary(tree)).toStrictEqual([`${defect.rule} ${defect.path}`]);
    });
  }

  // Why: the finding must name the right path, since the CLI prints it for the developer.
  it("a finding names the offending path", () => {
    const tree = validTree();
    tree.file(".claude/skills/tdd2/SKILL.md", skillMd("tdd2"));
    expect(summary(tree)).toStrictEqual(["duplicate-real-copy .claude/skills/tdd2"]);
  });

  // Why: a repo may run with only .agents (no Claude links); the link rule applies only when asked.
  it("missing links are reported only when required", () => {
    const tree = emptyTree();
    tree.file(".agents/skills/solo/SKILL.md", skillMd("solo"));
    expect(summary(tree, { scope: "repo", requireClaudeLinks: false })).toStrictEqual([]);
    expect(summary(tree)).toStrictEqual(["missing-symlink .agents/skills/solo"]);
  });

  // Why: a user home keeps Claude state that a repo must not have, so the allowance depends on scope.
  it("user-only Claude state is allowed for the user scope and rejected for a repo", () => {
    const tree = validTree();
    tree.file(".claude/synced/a.md");
    tree.file(".claude/skills/synced/note.md");
    tree.file(".claude/projects/p.json");
    tree.file(".agents/projects/p.json");
    expect(summary(tree, { scope: "user", requireClaudeLinks: true })).toStrictEqual([]);
    expect(summary(tree)).toStrictEqual([
      "duplicate-real-copy .claude/projects/p.json",
      "duplicate-real-copy .claude/skills/synced",
    ]);
  });

  // Why: several defects at once must all be reported, in one stable order.
  it("combined defects are all reported, sorted by path", () => {
    const tree = validTree();
    tree.file(".claude/skills/tdd2/SKILL.md", skillMd("tdd2"));
    tree.link(".claude/skills/evil", "../../../outside");
    tree.link(".claude/skills/gone", "../../.agents/skills/gone");
    tree.file(".agents/skills/bare/x");
    expect(summary(tree)).toStrictEqual([
      "missing-skill-md .agents/skills/bare",
      "missing-symlink .agents/skills/bare",
      "symlink-escape .claude/skills/evil",
      "broken-symlink .claude/skills/gone",
      "duplicate-real-copy .claude/skills/tdd2",
    ]);
  });

  // Why: a link loop must be reported, not followed forever or skipped.
  it("a symlink loop is a broken link", () => {
    const tree = validTree();
    tree.link(".claude/skills/loop-a", "loop-b");
    tree.link(".claude/skills/loop-b", "loop-a");
    expect(summary(tree)).toStrictEqual([
      "broken-symlink .claude/skills/loop-a",
      "broken-symlink .claude/skills/loop-b",
    ]);
  });

  // Why: a link chain that leaves the root and bounces back inside must still be caught as an escape.
  it("a symlink chain that leaves the root and returns is an escape", () => {
    const tree = emptyTree();
    tree.file(".agents/skills/a/SKILL.md", skillMd("a"));
    tree.link(".claude/skills/a", "../../../outside/a");
    symlinkSync(join(tree.root, ".agents/skills/a"), join(tree.outside, "a"));
    expect(summary(tree)).toStrictEqual(["symlink-escape .claude/skills/a"]);
  });

  // Why: a link that traverses through an escaping parent link must be caught without following outside the root.
  it("a symlink through an escaping parent link is an escape", () => {
    const tree = emptyTree();
    tree.file(".agents/skills/a/SKILL.md", skillMd("a"));
    tree.link(".claude/hop", "../../outside");
    symlinkSync(join(tree.root, ".agents/skills/a"), join(tree.outside, "a"));
    tree.link(".claude/skills/a", "../hop/a");
    expect(summary(tree)).toStrictEqual(["symlink-escape .claude/hop", "symlink-escape .claude/skills/a"]);
  });

  // Why: the filesystem root "/" must be accepted as a valid root without containment prefix bugs.
  it("the filesystem root is accepted as a root", () => {
    const report = verifyAgentsLayout("/", REPO);
    expect(Array.isArray(report.findings)).toBe(true);
  });

  // Why: .agents, .agents/skills, .claude and .claude/skills must be real folders; a link hides everything below it.
  it("linked canonical folders are reported as findings", () => {
    const cases: ReadonlyArray<{ path: string; target: string }> = [
      { path: ".agents", target: "store" },
      { path: ".agents/skills", target: "../store" },
      { path: ".claude", target: "store" },
      { path: ".claude/skills", target: "../store" },
    ];
    for (const { path, target } of cases) {
      const tree = emptyTree();
      tree.file("store/a/SKILL.md", "# invalid frontmatter\n");
      tree.link(path, target);
      expect(summary(tree), path).toStrictEqual([`broken-symlink ${path}`]);
    }
  });

  // Why: a link in .claude with a counterpart in .agents (or any skill link) must resolve to that exact path and kind.
  it("a link in .claude pointing to the wrong target or kind is rejected", () => {
    const tree = emptyTree();
    tree.file(".agents/skills/a/SKILL.md", skillMd("a"));
    tree.file(".agents/rules/r.md");
    tree.dir("other");
    tree.link(".claude/skills/a", "../../other");
    tree.link(".claude/rules/r.md", "../../other");
    expect(summary(tree)).toStrictEqual(["broken-symlink .claude/rules/r.md", "broken-symlink .claude/skills/a"]);
  });

  // Why: a link in .claude with no counterpart in .agents that stays inside the root is allowed.
  it("a Claude-only link inside the root passes", () => {
    const tree = validTree();
    tree.file("docs/local.md");
    tree.link(".claude/notes/local.md", "../../docs/local.md");
    expect(summary(tree)).toStrictEqual([]);
  });

  // Why: a folder in .claude colliding with a file in .agents (or the reverse) must be reported without crashing.
  it("file and folder collisions between .claude and .agents are reported without crashing", () => {
    const tree = emptyTree();
    tree.file(".agents/rules/r.md");
    tree.file(".claude/rules/r.md/x");
    tree.file(".agents/rules/dir/a.md");
    tree.file(".claude/rules/dir");
    expect(summary(tree)).toStrictEqual([
      "duplicate-real-copy .claude/rules/dir",
      "duplicate-real-copy .claude/rules/r.md",
    ]);
  });
});
