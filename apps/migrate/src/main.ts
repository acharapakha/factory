import { isAbsolute } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { migrationPlan } from "@acharapakha/factory-platform-db/migrate";

/** The only reasons that are shown, all written here. Any other error could quote a login. */
class Reason extends Error {}

const unusableRoot = "FACTORY_SECRETS_ROOT must be an absolute folder of this user with mode 0700, without links.";
const args = process.argv.slice(2);
const command = args.length === 1 ? args[0] : undefined;

try {
  if (
    args.length > 1 ||
    (command !== undefined &&
      command !== "verify" &&
      command !== "inventory" &&
      command !== "directory" &&
      command !== "check")
  )
    throw new Reason("Expected no arguments, verify, inventory, directory or check.");
  const root = process.env.FACTORY_SECRETS_ROOT ?? "";
  if (!isAbsolute(root)) throw new Reason(unusableRoot);
  const store = fileSecretStore({ root });
  if ((await store.health()).status !== "ok") throw new Reason(unusableRoot);
  let unusableRole: string | undefined;
  const plan = migrationPlan();
  const execute = command === undefined ? plan.run : plan[command];
  const outcome = await execute({
    host: process.env.PGHOST ?? "",
    database: process.env.PGDATABASE ?? "",
    port: Number(process.env.PGPORT ?? 5432),
    async password(role) {
      const secret = await store.get(`postgres/${role}`);
      // The runner refuses an empty password or one with a NUL byte, without saying which role it was for.
      const text = secret.ok ? secret.value.revealText() : "";
      if (!secret.ok || !text || text.includes("\0")) {
        unusableRole = role;
        throw new Error("Credential unavailable");
      }
      return secret.value;
    },
  });
  if (unusableRole) throw new Reason(`No usable password for ${unusableRole} in FACTORY_SECRETS_ROOT.`);
  if (outcome === "unreachable") throw new Reason("The database at PGHOST and PGPORT can't be reached.");
  if (outcome === "refused login") throw new Reason("The database refused the password of factory_migrator.");
  if (command !== "check" && outcome === "expand") throw new Reason("The database schema is older than this build.");
  if (
    (command === "inventory" || command === "directory" || command === "check") &&
    outcome === "RECOVERY_PLAN_REQUIRED"
  )
    throw new Reason("The database schema is newer than this build.");
  if (command === "check" && (outcome === "ready" || outcome === "expand")) {
    process.stdout.write(`${outcome}\n`);
  } else if (typeof outcome === "object" && "state" in outcome) {
    process.stdout.write(`${JSON.stringify(outcome)}\n`);
    if (outcome.state === "incomplete") process.exitCode = 1;
  } else if (typeof outcome === "object")
    throw new Reason(
      `This version changes the database, and only build ${outcome.openTicketsNeed} can end the open tickets. ` +
        `Go back to it (git checkout ${outcome.openTicketsNeed.split("-")[0]}), let them end or cancel them, then update again.`,
    );
  else if (outcome === "RECOVERY_PLAN_REQUIRED")
    throw new Reason(
      "This version of the factory is older than its database and can't use it. Nothing in the database was changed. " +
        "Start the newer version again, or restore the copy of the database from before the update.",
    );
  else if (outcome !== "ready") throw new Error("Not ready");
} catch (error) {
  const stopped =
    command === "inventory"
      ? "Database inventory stopped."
      : command === "verify"
        ? "Database verification stopped."
        : command === "check"
          ? "Database check stopped."
          : "Migration stopped.";
  process.stderr.write(`${stopped}${error instanceof Reason ? ` ${error.message}` : ""}\n`);
  process.exitCode = 1;
}
