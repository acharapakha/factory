# From a research report to tickets

A research ticket whose title starts with `Plan:` holds only the goal and is started with `factory start <ticket> --work-type research`. When its report is there, save it with `factory result <item> --json > report.json`. Run `node packages/connectors/linear-agent/scripts/create-tickets.ts report.json --connector linear:agent:<organization ID>:<name> --team <team ID>` and read what the command shows. Then run it again with `--seen <digest>` as its last line says, with `FACTORY_CLAUDE_PROGRAM` and `FACTORY_LINEAR_PLUGIN` set, to create the tickets.

## The text for the research ticket

Plan the work as tickets that the factory can build. Before the block, state in one sentence the chosen direction and the reason for it. Your findings must hold exactly one block that starts with three backticks and `json`, and it holds the list of tickets. All your findings together have at most 16,000 characters, so a plan holds about eight tickets. If there is more to do, also say before the block what the plan leaves out.

### The fields

The block holds one JSON object with these two fields and no others:

- `version`: the number 1.
- `tickets`: a list of 1 to 20 tickets.

Each ticket has these fields and no others. All but `notes` are needed.

- `key`: 1 to 24 characters of `a-z`, `0-9` and `-`, starting with a letter. No two tickets have the same key.
- `title`: one line of text, not empty.
- `today`: what is wrong today. Text, not empty.
- `after`: what is true afterwards. Text, not empty.
- `notes`: more that the builder has to know. Text. It may be Markdown with a list, one point per line, and long notes should be.
- `checks`: a list of at least one check, each with these fields and no others:
  - `text`: one line of text, not empty.
- `blockedBy`: a list of the keys of the tickets that this one waits for, or an empty list. Each key is in the list, and no tickets wait for each other in a circle.

No field may hold a line that is itself a checkbox.

### A ticket that the factory can build

- Describe one change: what is wrong today, and what is true afterwards.
- Give the exact texts and numbers. The agent that builds the ticket can't ask anybody while it works.
- Write each result as one check.
- In `today`, `after` and `notes`, put names of code, addresses and options in backticks. The tracker can turn a bare name with a dot into a link.

### An example

```json
{
  "version": 1,
  "tickets": [
    {
      "key": "parse-duration",
      "title": "Read a duration such as 90s or 5m",
      "today": "A time limit can only be given in milliseconds.",
      "after": "The duration parser turns 90s into 90000 and 5m into 300000. Other text gives undefined.",
      "notes": "Keep the conversion to whole milliseconds.",
      "checks": [{ "text": "Both units convert to milliseconds and invalid text is rejected." }],
      "blockedBy": []
    },
    {
      "key": "timeout-option",
      "title": "Take a duration in the --timeout option",
      "today": "--timeout takes only milliseconds.",
      "after": "--timeout takes a duration. For other text the program prints: --timeout needs a duration such as 90s",
      "checks": [{ "text": "The option accepts 90s and 5m and reports invalid durations." }],
      "blockedBy": ["parse-duration"]
    }
  ]
}
```
