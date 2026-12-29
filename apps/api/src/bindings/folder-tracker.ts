import { join } from "node:path";
import { ticketsFolderWorkSource } from "@acharapakha/factory-connectors/tickets-folder";
import type { TrackerEntry } from "./trackers.ts";

/** In capitals, the name is the prefix of a ticket's published key, such as `NOTES-12`. */
const FOLDER = /^folder:([A-Za-z][A-Za-z0-9]{0,15})$/;

/** Folders of Markdown files, each in `tickets/<name>` of the factory's data folder. */
export const folderTracker = (env: NodeJS.ProcessEnv): TrackerEntry => ({
  id: "connector-tickets-folder",
  title: "The folder of tickets",
  connect() {
    // The queue is read again and again, and one sentence about a file is enough.
    const said = new Set<string>();
    const report = (sentence: string) => {
      if (!said.has(sentence)) process.stderr.write(`${sentence}\n`);
      said.add(sentence);
    };
    return ({ connectorInstanceId, allowedTeamIds }) => {
      const [, name] = FOLDER.exec(connectorInstanceId) ?? [];
      const data = env.FACTORY_DATA_ROOT;
      if (!data || !name || !allowedTeamIds.includes(name)) return undefined;
      const folder = join(data, "tickets", name);
      const source = ticketsFolderWorkSource({ folder, name, report });
      return {
        ...source,
        async health() {
          const found = await source.health();
          return found.status === "ok" ? found : { status: "unavailable", reason: folder };
        },
      };
    };
  },
  refuseId: (connectorInstanceId) =>
    FOLDER.test(connectorInstanceId)
      ? undefined
      : "The folder of tickets needs connectorInstanceId folder:<name>, with a name of at most 16 letters " +
        "and digits that begins with a letter, such as folder:notes.",
  advice: (folder) =>
    folder === undefined
      ? "Put the name of the tickets folder into allowedTeamIds, such as [NOTES] for folder:NOTES."
      : `Make the folder ${folder} for the tickets, and not as a link.`,
});
