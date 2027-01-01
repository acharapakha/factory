import { expect, it } from "bun:test";
import { ADAPTER_VERSION as agy } from "../packages/connectors/runtime-agy/src/settings.ts";
import { ADAPTER_VERSION as claude } from "../packages/connectors/runtime-claude/src/settings.ts";
import { ADAPTER_VERSION as codex } from "../packages/connectors/runtime-codex/src/settings.ts";
import { digest } from "../packages/contracts/src/digest.ts";
import { toolCatalogue } from "../packages/contracts/src/validate.ts";
import {
  type RuntimeFacts,
  releaseChanges,
  runtimeManifest,
  servedTools,
} from "../packages/features/projects/src/release.ts";
import { WORKSPACE_TOOL_NAMES } from "../packages/features/session/src/activities/host/index.ts";

/** What each factory gave its agents, oldest first. The first entry is the factory before the handoff tool. */
const factories = [
  {
    adapters: { claude: "claude-host-5", codex: "codex-host-6", agy: "agy-host-2" },
    tools: "sha256:267269b297f3c2b56d53f8c5d27139a36df7f05914a1a9569aac35aceeb6f2e2",
  },
  {
    adapters: { claude: "claude-host-6", codex: "codex-host-7", agy: "agy-host-3" },
    tools: "sha256:47e9c838af1c92543daaf407d29d04adcd96ffdce4e1210aafdf787874b75226",
  },
];
const advice =
  "The factory's tools or adapter versions changed. For a new tool, raise ADAPTER_VERSION in " +
  "packages/connectors/runtime-claude, runtime-codex and runtime-agy. Then add an entry with the new versions and the " +
  "new digest to the end of this list, and leave the earlier entries as they are. Without new versions, every project " +
  "with an open ticket stays stopped after the update. To drop or rename a tool, new versions are not enough: an open " +
  "ticket can still name it, and its next agent then doesn't start. Solve that first.";

const profile = { model: "model", effort: "high", modelClass: "coding" };
const project = {
  profileId: "claude",
  storedProfiles: {
    claude: { ...profile, provider: "claude" },
    codex: { ...profile, provider: "codex" },
    agy: { ...profile, provider: "agy" },
  },
  helpers: false,
};
function installed({ adapters, tools }: (typeof factories)[number]): RuntimeFacts {
  const pins = Object.entries(adapters).map(([provider, adapterVersion]) => [
    provider,
    { adapterVersion, configDigest: digest([adapterVersion, tools]), cliVersion: "1", cliDigest: digest(provider) },
  ]);
  return { pins: Object.fromEntries(pins), sandboxImageDigest: digest("image"), workflowBuild: "build", packs: [] };
}

// Why: a project with an open ticket doesn't start if the tools differ under the same adapter version, and the ticket
// can't end while its project doesn't run.
it("open tickets of every earlier factory go on with the tools of this one", () => {
  const tools = digest([...servedTools(true), ...WORKSPACE_TOOL_NAMES].toSorted());
  const current = { adapters: { claude, codex, agy }, tools };
  expect<unknown>(factories.at(-1), advice).toEqual(current);
  const now = installed(current);
  const release = (facts: RuntimeFacts) => runtimeManifest(project, facts, toolCatalogue, []);
  const used = new Set(Object.keys(project.storedProfiles));
  for (const earlier of factories.slice(0, -1))
    expect(releaseChanges(release(installed(earlier)), release(now), now, used), advice).toEqual([]);
});
