import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { type ClientPrincipal, validateCommandId } from "@acharapakha/factory-contracts";
import { isOwner, readRunPlace, readTicketPlace } from "@acharapakha/factory-platform-db";
import {
  memoryRepositories,
  openMemoryProject,
  setUpMemoryProject,
} from "@acharapakha/factory-platform-db/started-service-store";
import {
  type Computer,
  confirmProjectChange,
  type EnvironmentReader,
  PlaceRefusal,
  type PlaceWish,
  reviewPlace,
  switchPlace,
} from "../src/api/index.ts";

const snapshot = JSON.parse(
  readFileSync(
    new URL("../../../contracts/fixtures/valid/settings/SettingsSnapshotResult/machine.json", import.meta.url),
    "utf8",
  ),
).value;
const person = {
  kind: "client",
  actor: { instanceId: "local", kind: "human", actorId: "owner" },
  principalScopeId: "owner",
  clientId: "desk",
  accountId: "owner",
  sessionId: "login",
  origin: "human",
  verifiedOwnerChannel: true,
  channel: "cli",
} as const satisfies ClientPrincipal;
type Prove = Parameters<typeof switchPlace>[4];
const mac: Computer = { platform: "darwin", exists: (path) => path !== "~/gone" };

function setup() {
  const project = openMemoryProject();
  const { projectId } = project;
  setUpMemoryProject(project, "owner", snapshot);
  const environment = { run: "container", readable: ["/opt/jdk"], commands: { test: "make test" } } as const;
  let file: Awaited<ReturnType<EnvironmentReader>> = {
    projectId,
    environment: { ...environment, readable: [...environment.readable] },
    npmRegistry: false,
  };
  const open = () => {
    const opened = memoryRepositories("owner", project, []);
    opened.grant(1);
    opened.grantInstance();
    return opened;
  };
  let store = open();
  let number = 0;
  let shown = "";
  const wish = (fields: Pick<PlaceWish, "place"> & Partial<PlaceWish>): PlaceWish => {
    const commandId = `command-${++number}`;
    if (!validateCommandId(commandId)) expect.unreachable();
    return { projectId, commandId, ...fields };
  };
  /** The owner answers in a terminal. The stand-in for the confirmation takes only a yes to the digest it was given. */
  const answering =
    (answer: string, meanwhile = () => {}): Prove =>
    async (change) => {
      const result = await confirmProjectChange(change, {
        approvalCode: false,
        async ownerScope(caller, ref) {
          const scope = await store.database.resolveScope(caller, ref);
          return scope.ok && isOwner(scope.value) ? scope.value : undefined;
        },
        async stepUp() {
          let digest = "";
          return {
            sampledAt: () => Date.now(),
            waiting: async () => undefined,
            async challenge(_id, hash) {
              digest = hash;
              return { ok: true, value: `challenge-${++number}` };
            },
            async verify(challengeId, said, aggregateDigest) {
              if (said !== "yes" || aggregateDigest !== digest) return { ok: false, error: { kind: "invalid_input" } };
              const approvalId = `project-change:${projectId}`;
              return { ok: true, value: { approvalId, aggregateDigest, challengeId, method: "yes" } };
            },
          };
        },
        async readAnswer(preview) {
          shown = preview;
          meanwhile();
          return answer;
        },
      });
      if (!result.ok) throw new Error(result.error);
      return { proof: result.value, approvalCode: false };
    };
  const read: EnvironmentReader = async () => file;
  const context = async () => {
    const scope = await store.database.resolveScope(person.actor, projectId);
    if (!scope.ok) expect.unreachable();
    return scope.value;
  };
  return {
    project,
    wish,
    answering,
    shown: () => shown,
    change(fields: Partial<NonNullable<typeof file>>) {
      file = file && { ...file, ...fields };
    },
    move: (wish: PlaceWish, prove = answering("yes"), owner: ClientPrincipal = person, computer = mac) =>
      switchPlace(store.database, store.directory, owner, wish, prove, read, computer),
    review: (wish: PlaceWish, owner: ClientPrincipal = person) => reviewPlace(store.database, owner, wish, read, mac),
    place: async () => readRunPlace(await context()),
    ticket: async (itemId: string) => readTicketPlace(await context(), itemId),
    restart() {
      store = open();
    },
  };
}

describe("place", () => {
  it("the owner's confirmed choice counts for new tickets, also after a restart and over the file", async () => {
    const { project, wish, move, place, restart, shown, ticket } = setup();
    expect(await place()).toMatchObject({ place: "sandbox", file: "sandbox", choices: 0 });
    project.intakes.set("open", {} as never);
    const first = wish({ place: "machine" });
    expect(await move(first)).toMatchObject({ disposition: "applied", resultingRef: { revision: "1" } });
    expect(shown()).toContain('"/opt/jdk"');
    expect(shown()).toContain('test: "make test"');
    restart();
    const access = { place: "machine", readable: ["/opt/jdk"], commands: { test: "make test" }, choices: 1 };
    expect(await place()).toMatchObject({ place: "machine", file: "sandbox", chosen: access });
    // The ticket that was open began before the first choice, so the file still says where it works.
    expect([await ticket("open"), await ticket("later")]).toMatchObject([undefined, access]);

    project.intakes.set("later", {} as never);
    expect(await move(wish({ place: "sandbox" }))).toMatchObject({ resultingRef: { revision: "2" } });
    expect([await ticket("open"), await ticket("later"), await ticket("last")]).toMatchObject([
      undefined,
      access,
      { place: "sandbox", choices: 2 },
    ]);
    // A repeat of the first command answers with its receipt and moves nothing.
    expect(await move(first, async () => expect.unreachable())).toMatchObject({ resultingRef: { revision: "1" } });
    expect((await place())?.place).toBe("sandbox");
  });

  it("nothing moves without a yes to exactly the words that were shown", async () => {
    const { answering, change, move, place, review, wish } = setup();
    const asked = wish({ place: "machine", readable: [], commands: { build: "make" } });
    const words = await review(asked);
    if (!("text" in words)) expect.unreachable();
    expect(words.text).toContain("without a container");
    for (const answer of ["", "no", words.digest]) await expect(move(asked, answering(answer))).rejects.toThrow();
    // The words are bound to the folders and the commands, so a wider wish has other ones.
    expect(await review({ ...asked, readable: ["/opt/other"] })).not.toMatchObject({ digest: words.digest });
    const fromFile = wish({ place: "machine" });
    const edited = answering("yes", () => change({ environment: { run: "container", readable: ["/opt/other"] } }));
    await expect(move(fromFile, edited)).rejects.toMatchObject({ code: "stale_revision" });
    // A confirmation of one wish moves nothing for another.
    const proven = await new Promise<Awaited<ReturnType<Prove>>>((resolve) => {
      void move(asked, async (subject) => {
        resolve(await answering("yes")(subject));
        throw new Error("The terminal closed");
      }).catch(() => {});
    });
    await expect(move(wish({ place: "machine", readable: ["/opt/other"] }), async () => proven)).rejects.toMatchObject({
      code: "stale_revision",
    });
    expect(await place()).toMatchObject({ place: "sandbox", choices: 0 });
  });

  it("no login but the owner's own sees the words or moves a project", async () => {
    const { move, place, project, review, wish } = setup();
    const unseen: Prove = async () => expect.unreachable("Asked another login");
    const { channel, ...bare } = person;
    const unverified = { ...bare, verifiedOwnerChannel: false } as const;
    const delegate = {
      instanceId: "local",
      kind: "client",
      actorId: "program",
      onBehalfOf: "owner",
      via: "x",
    } as const;
    project.grants.set("program", 1);
    for (const caller of [
      { ...unverified, origin: "run" },
      { ...unverified, origin: "chat", actor: delegate },
      { ...unverified, origin: "connector" },
      { ...person, actor: { ...person.actor, actorId: "stranger" } },
    ] as ClientPrincipal[]) {
      await expect(review(wish({ place: "machine" }), caller)).rejects.toMatchObject({ code: "not_owner" });
      await expect(move(wish({ place: "machine" }), unseen, caller)).rejects.toMatchObject({ code: "not_owner" });
    }
    expect(await place()).toMatchObject({ place: "sandbox", choices: 0 });
  });

  it("a move that could not work is refused in words before the owner is asked", async () => {
    const { change, move, place, wish } = setup();
    const unseen: Prove = async () => expect.unreachable("Asked for a move that can't work");
    const refused = (fields: Parameters<typeof wish>[0], why: RegExp, computer = mac) =>
      expect(move(wish(fields), unseen, person, computer)).rejects.toThrow(
        expect.toSatisfy((error: unknown) => error instanceof PlaceRefusal && why.test(error.sentence)),
      );
    await refused({ place: "machine" }, /only on a Mac/, { ...mac, platform: "linux" });
    await refused({ place: "machine" }, /uses 50000/, { ...mac, openPort: "50000" });
    await refused({ place: "sandbox" }, /already work in the sandbox/);
    await refused({ place: "sandbox", readable: ["/opt"] }, /only for work on this Mac/);
    await refused({ place: "machine", readable: ["/opt", "~/gone"] }, /^~\/gone isn't on this Mac/);
    change({ npmRegistry: true });
    await refused({ place: "machine" }, /npmRegistry/);
    change({ npmRegistry: false, projectId: "other" });
    await refused({ place: "machine" }, /names another project/);
    expect((await place())?.choices).toBe(0);
  });
});
