# From a research report to tickets

A research ticket whose title starts with `Plan:` holds only the goal and is started with `factory start <ticket> --work-type research`. When its report is there, save it with `factory result <item> --json > report.json`. Run `node packages/connectors/linear-agent/scripts/create-tickets.ts report.json --connector linear:agent:<organization ID>:<name> --team <team ID>` and read what the command shows. Then run it again with `--seen <digest>` as its last line says, with `FACTORY_CLAUDE_PROGRAM` and `FACTORY_LINEAR_PLUGIN` set, to create the tickets.

## The text for the research ticket

Plan the work as tickets that the factory can build. Your findings must hold exactly one block that starts with three backticks and `json`, and it holds the list of tickets. All your findings together have at most 16,000 characters, so a plan holds about eight tickets. If there is more to do, say first, before the block, what the plan leaves out.

### The fields

The block holds one JSON object with these two fields and no others:

- `version`: the number 1.
- `tickets`: a list of 1 to 20 tickets.

Each ticket has these fields and no others. All but `notes` are needed.

- `key`: 1 to 24 characters of `a-z`, `0-9` and `-`, starting with a letter. No two tickets have the same key.
- `title`: one line of text, not empty.
- `today`: what is wrong today. Text, not empty.
- `after`: what is true afterwards. Text, not empty.
- `files`: a list of 1 to 4 paths. Each is one line, not empty, without backticks or control characters.
- `notes`: more that the builder has to know. Text. It may be Markdown with a list, one point per line, and long notes should be.
- `checks`: a list of at least one check, each with these fields and no others:
  - `text`: one line of text, not empty.
  - `command`: optional. It starts with `pnpm ` or `node --test ` and goes on, has at most 1,000 characters and holds no backtick or control character. A ticket has at most 20 commands.
- `blockedBy`: a list of the keys of the tickets that this one waits for, or an empty list. Each key is in the list, and no tickets wait for each other in a circle.

If two tickets name the same file, one must wait for the other, directly or through other tickets. No field may hold a line that is itself a checkbox.

### A ticket that the factory can build

- Describe one change: what is wrong today, and what is true afterwards.
- Name the files, four at most, and in `notes` a place in the code to copy from.
- Give the exact texts and numbers. The agent that builds the ticket can't ask anybody while it works.
- Ask for a test that fails before the change. That agent has no Docker and no database, and it reaches only the hosts that the project allows.
- Write each result as one check.
- Commands stand only in `command`, never in backticks in the `text` of a check. The factory runs them itself on the finished commit.
- In `today`, `after` and `notes`, put names of code, paths, addresses and options in backticks. The tracker can turn a bare name with a dot into a link.
- No command runs the whole test suite of a package. Name the test files.
- Name every command that the repository's CI can refuse, such as lint and type checks. The lint comes last.
- Give two tickets that change the same file an order with `blockedBy`.

### An example

```json
{
  "version": 1,
  "tickets": [
    {
      "key": "parse-duration",
      "title": "Read a duration such as 90s or 5m",
      "today": "A time limit can only be given in milliseconds.",
      "after": "parseDuration in src/duration.ts turns 90s into 90000 and 5m into 300000. Other text gives undefined.",
      "files": ["src/duration.ts", "tests/duration.test.ts"],
      "notes": "Copy the form of the function in src/size.ts.",
      "checks": [
        { "text": "The test of both units and of wrong text passes:", "command": "node --test tests/duration.test.ts" },
        { "text": "Types are right:", "command": "pnpm run typecheck" },
        { "text": "The lint passes:", "command": "pnpm run lint" }
      ],
      "blockedBy": []
    },
    {
      "key": "timeout-option",
      "title": "Take a duration in the --timeout option",
      "today": "--timeout takes only milliseconds.",
      "after": "--timeout takes a duration. For other text the program prints: --timeout needs a duration such as 90s",
      "files": ["src/cli.ts", "src/duration.ts", "tests/cli.test.ts"],
      "checks": [
        { "text": "The test of the option passes:", "command": "node --test tests/cli.test.ts" },
        { "text": "Types are right:", "command": "pnpm run typecheck" },
        { "text": "The lint passes:", "command": "pnpm run lint" }
      ],
      "blockedBy": ["parse-duration"]
    }
  ]
}
```
