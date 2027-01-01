import { deviceLogins, LoginError } from "@acharapakha/factory-connectors/client-auth-file";
import { fileSecretStore } from "@acharapakha/factory-connectors/secrets-file";
import { enrollStepUp, StepUpSetupError, type StepUpTerminal, stepUpError } from "./step-up.ts";

export const loginsFor = (env: NodeJS.ProcessEnv) => deviceLogins(env.FACTORY_LOGIN_ROOT ?? "", fileSecretStore);
export const logins = loginsFor(process.env);
export const clientAuth = logins.clientAuth;

export const loginErrorMessages: Readonly<Record<LoginError["code"], string>> = {
  locked:
    "Login store locked by another command. Remove the .writer folder in FACTORY_LOGIN_ROOT only if no login command is running.",
  folder: "FACTORY_LOGIN_ROOT must be an absolute folder of this user with mode 0700, without links.",
  none: "No login exists yet. Create one with: login create <device>",
  store: "Login store is damaged or missing.",
  clock: "Cannot issue a login. Check the system clock.",
  name: "Invalid login name.",
  unknown: "Unknown device.",
  via: "Cannot change --via on renewal.",
  channel: "Invalid login channel.",
  changed: "Cannot change --channel on renewal.",
  chats: "Cannot change --chats on renewal.",
  mcp: "Use the same MCP grant flag to renew or revoke this login. Choose an unused name for a new grant.",
  takeover: "Use --takeover only to create, renew or revoke a takeover login. Choose an unused name for a new grant.",
};

export const loginCommandFailed = "Login command failed.";

class InvalidCommand extends Error {}
class OwnerOnly extends Error {}
class NoValidLogin extends Error {}

export function operatorError(error: unknown) {
  if (error instanceof InvalidCommand) return "Invalid login command.";
  if (error instanceof OwnerOnly) return "Only the owner can do this. Set FACTORY_TOKEN to the owner's own login.";
  if (error instanceof NoValidLogin)
    return "FACTORY_TOKEN holds no valid login. If you are the owner, run: unset FACTORY_TOKEN. Then make a new login with: login create <device>";
  if (error instanceof LoginError) return loginErrorMessages[error.code];
  if (error instanceof StepUpSetupError) return stepUpError(error);
  return loginCommandFailed;
}

/**
 * Keeps a program from making itself another login with the token it was given, also once that has ended. A login for chats is made in the owner's
 * name, so that one needs the owner's own token. Whoever can write the login folder can still go around this.
 */
async function ownerAtTerminal(needed: boolean, devices: typeof logins, token: string | undefined) {
  if (!token) {
    if (needed) throw new OwnerOnly();
    return;
  }
  const login = await devices.clientAuth(token).authenticate();
  if (login.ok) {
    if (!login.value.verifiedOwnerChannel) throw new OwnerOnly();
    return;
  }
  // Throws when the folder or the store is the reason. Before the first login no token can be valid.
  await devices.list().catch((error: unknown) => {
    if (!(error instanceof LoginError && error.code === "none")) throw error;
  });
  // A withdrawn or expired login of a program looks the same as the owner's, so none of them goes on.
  throw new NoValidLogin();
}

export async function operator(
  args: string[],
  {
    env = process.env,
    devices = loginsFor(env),
    token = env.FACTORY_TOKEN,
    write = (text: string) => process.stdout.write(text),
    terminal,
  }: {
    env?: NodeJS.ProcessEnv;
    devices?: typeof logins;
    token?: string;
    write?: (text: string) => void;
    terminal?: StepUpTerminal;
  } = {},
) {
  const [command, verb, device, flag, value] = args;
  if (command === "login") {
    const takeover = flag === "--takeover" && args.length === 4;
    const mcp =
      args.length === 4
        ? flag === "--mcp"
          ? "mcp-read"
          : flag === "--mcp-takeover"
            ? "mcp-takeover"
            : undefined
        : undefined;
    if (verb === "list" && args.length === 2) {
      write(`${JSON.stringify(await devices.list())}\n`);
      return;
    }
    if (verb === "create" && device !== undefined) {
      const chats = args.length === 4 && flag === "--chats";
      if (
        args.length !== 3 &&
        !chats &&
        !takeover &&
        !mcp &&
        !(args.length === 5 && (flag === "--via" || flag === "--channel"))
      )
        throw new InvalidCommand();
      await ownerAtTerminal(chats || takeover || mcp !== undefined, devices, token);
      const reveal = await devices.create(
        device,
        flag === "--via" ? value : undefined,
        flag === "--channel" ? value : undefined,
        chats,
        takeover,
        mcp,
      );
      write(`${reveal()}\n`);
      return;
    }
    if (verb === "revoke" && device !== undefined && (args.length === 3 || takeover || mcp)) {
      await ownerAtTerminal(takeover || mcp !== undefined, devices, token);
      await devices.revoke(device, takeover, mcp);
      return;
    }
  }
  if (command === "stepup") {
    if (verb === "enroll" && args.length === 2) {
      await ownerAtTerminal(false, devices, token);
      await enrollStepUp({ root: env.FACTORY_SECRETS_ROOT ?? "", ...(terminal && { terminal }) });
      return;
    }
    throw new StepUpSetupError("invalid_command");
  }
  throw new InvalidCommand();
}
