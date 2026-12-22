import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { type Options, type Rule, verifyAgentsLayout } from "../src/index.ts";
import { emptyTree, skillMd, type Tree, validTree } from "./support/tree.ts";

const REPO: Options = { scope: "repo", requireClaudeLinks: true };

function summary(tree: Tree, options: Options = REPO): string[] {
  return verifyAgentsLayout(tree.root, options).findings.map((finding) => `${finding.rule} ${finding.path}`);
}

// Why: a repo that follows the layout, Claude-only files included, must pass and say what it checked.
test("a valid tree passes and the report counts what was verified", () => {
  const report = verifyAgentsLayout(validTree().root, REPO);
  assert.deepEqual(report.findings, []);
  assert.deepEqual(
    {
      skills: report.skills,
      sharedFiles: report.sharedFiles,
      agents: report.agentsPresent,
      claude: report.claudePresent,
    },
    { skills: 2, sharedFiles: 1, agents: true, claude: true },
  );
});

// Why: a repo with no .agents folder yet is clean, and the report says it found nothing to look at.
test("a root with neither folder passes and reports both absent", () => {
  const report = verifyAgentsLayout(emptyTree().root, REPO);
  assert.deepEqual(report, { findings: [], skills: 0, sharedFiles: 0, agentsPresent: false, claudePresent: false });
});

// Why: no root, or a file for a root, means nothing was checked: that must not look like a pass.
test("a root that is not a directory is refused", () => {
  const tree = emptyTree();
  tree.file("plain");
  assert.throws(() => verifyAgentsLayout(join(tree.root, "missing"), REPO));
  assert.throws(() => verifyAgentsLayout(join(tree.root, "plain"), REPO));
});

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

for (const [index, defect] of DEFECTS.entries()) {
  test(`${defect.rule} is reported alone (case ${index})`, () => {
    const tree = validTree();
    defect.break(tree);
    assert.deepEqual(summary(tree), [`${defect.rule} ${defect.path}`]);
  });
}

// Why: the finding must name the right path, since the CLI prints it for the developer.
test("a finding names the offending path", () => {
  const tree = validTree();
  tree.file(".claude/skills/tdd2/SKILL.md", skillMd("tdd2"));
  assert.deepEqual(summary(tree), ["duplicate-real-copy .claude/skills/tdd2"]);
});

// Why: a repo may run with only .agents (no Claude links); the link rule applies only when asked.
test("missing links are reported only when required", () => {
  const tree = emptyTree();
  tree.file(".agents/skills/solo/SKILL.md", skillMd("solo"));
  assert.deepEqual(summary(tree, { scope: "repo", requireClaudeLinks: false }), []);
  assert.deepEqual(summary(tree), ["missing-symlink .agents/skills/solo"]);
});

// Why: a user home keeps Claude state that a repo must not have, so the allowance depends on scope.
test("user-only Claude state is allowed for the user scope and rejected for a repo", () => {
  const tree = validTree();
  tree.file(".claude/synced/a.md");
  tree.file(".claude/skills/synced/note.md");
  tree.file(".claude/projects/p.json");
  tree.file(".agents/projects/p.json");
  assert.deepEqual(summary(tree, { scope: "user", requireClaudeLinks: true }), []);
  assert.deepEqual(summary(tree), [
    "duplicate-real-copy .claude/projects/p.json",
    "duplicate-real-copy .claude/skills/synced",
  ]);
});

// Why: several defects at once must all be reported, in one stable order.
test("combined defects are all reported, sorted by path", () => {
  const tree = validTree();
  tree.file(".claude/skills/tdd2/SKILL.md", skillMd("tdd2"));
  tree.link(".claude/skills/evil", "../../../outside");
  tree.link(".claude/skills/gone", "../../.agents/skills/gone");
  tree.file(".agents/skills/bare/x");
  assert.deepEqual(summary(tree), [
    "missing-skill-md .agents/skills/bare",
    "missing-symlink .agents/skills/bare",
    "symlink-escape .claude/skills/evil",
    "broken-symlink .claude/skills/gone",
    "duplicate-real-copy .claude/skills/tdd2",
  ]);
});

// Why: a link loop must be reported, not followed forever or skipped.
test("a symlink loop is a broken link", () => {
  const tree = validTree();
  tree.link(".claude/skills/loop-a", "loop-b");
  tree.link(".claude/skills/loop-b", "loop-a");
  assert.deepEqual(summary(tree), ["broken-symlink .claude/skills/loop-a", "broken-symlink .claude/skills/loop-b"]);
});
