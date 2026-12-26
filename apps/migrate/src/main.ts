import { isAbsolute } from "node:path";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { migrationPlan } from "@acharapakha/factory-platform-db/migrate";

/** The only reasons that are shown, all written here. Any other error could quote a login. */
class Reason extends Error {}

const unusableRoot = "FACTORY_SECRETS_ROOT must be an absolute folder of this user with mode 0700, without links.";

try {
  const root = process.env.FACTORY_SECRETS_ROOT ?? "";
  if (!isAbsolute(root)) throw new Reason(unusableRoot);
  const store = fileSecretStore({ root });
  if ((await store.health()).status !== "ok") throw new Reason(unusableRoot);
  let unusableRole: string | undefined;
  const outcome = await migrationPlan().run({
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
  if (typeof outcome === "object")
    throw new Reason(
      `This version changes the database, and only build ${outcome.openTicketsNeed} can end the open tickets. ` +
        `Go back to it (git checkout ${outcome.openTicketsNeed.split("-")[0]}), let them end or cancel them, then update again.`,
    );
  if (outcome === "RECOVERY_PLAN_REQUIRED")
    throw new Reason(
      "This version of the factory is older than its database and can't use it. Nothing in the database was changed. " +
        "Start the newer version again, or restore the copy of the database from before the update.",
    );
  if (outcome !== "ready") throw new Error("Not ready");
} catch (error) {
  process.stderr.write(`Migration stopped.${error instanceof Reason ? ` ${error.message}` : ""}\n`);
  process.exitCode = 1;
}
