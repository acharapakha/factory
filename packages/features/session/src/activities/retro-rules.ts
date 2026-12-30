// The rules of a retro: what a suggestion is and the block that `readSuggestions` of the work domain reads.

const FORMAT = `Look back at the work that the ticket text describes and suggest how to waste less. Your findings must hold exactly one block that starts with three backticks and \`json\`:

{"version":1,"suggestions":[{"title":"","happened":["TICKET-12"],"cost":"","change":"","expect":"","number":"returns","kind":"change"}]}

The block holds these fields and no others. All text is filled in.

- \`suggestions\`: a list of 0 to 3 suggestions.
- \`title\`: what to do, in a few words.
- \`happened\`: the tickets that show the waste, at least one.
- \`cost\`: what it cost. \`change\`: what to change. \`expect\`: what gets better.
- \`number\`: the number that should improve, one of \`failed_tries\`, \`returns\`, \`joins\`, \`time_to_end\`, \`waiting_for_owner\`, \`checks\`, \`tokens\`, \`added_lines\`.
- \`kind\`: \`change\` (work in this repository), \`setting\` (the user changes a setting) or \`factory\` (how this user's factory works: its instructions, skills, kinds of work or a missing connector).
- \`own\`: optional, and only for the kind \`factory\`: {"kind":"instruction","name":"","text":""}. Its \`kind\` is \`instruction\` (\`name\` is one of \`all\`, \`lead\`, \`validator\`, \`researcher\`, \`implement\`, \`review\`, \`investigate\`), \`skill\` or \`work-type\`, and \`text\` is the whole new content of that one file, so the user reads exactly what will count. Improve an existing instruction in \`own.instructions\` when one fits instead of adding another entry; \`own.entries\` gives only names, so don't replace one with \`own\` or add a duplicate. Leave \`own\` out for an existing entry in \`own.entries\` or something that somebody has to build, such as a tool or a connector.

Suggest the smallest change that removes the most waste. Name the tickets that show it. An empty list is a good answer. Don't repeat a suggestion that the text lists as declined.`;

export const RETRO_RULES: readonly string[] = [FORMAT];
