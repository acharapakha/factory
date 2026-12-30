import { confirmPlanTicketAbsent } from "./plan-tickets.ts";

const args = process.argv.slice(2);
const [data, project, item, key] = args;
try {
  if (args.length !== 4 || !data || !project || !item || !key)
    throw new Error(
      "Usage: node apps/api/src/bindings/confirm-plan-ticket-absent.ts <data-folder> <project-uuid> <item-id> <ticket-key>",
    );
  await confirmPlanTicketAbsent(data, project, item, key);
  process.stdout.write("Confirmation recorded. The factory will check the tracker before retrying.\n");
} catch (error) {
  process.stderr.write(
    `${error instanceof Error && !("code" in error) ? error.message : "Could not record the confirmation. Check access to the factory data folder."}\n`,
  );
  process.exitCode = 1;
}
