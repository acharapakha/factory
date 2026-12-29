// Start a real connector call in a host the test can kill without calling dispose.
import { linearAgentWorkSource } from "@acharapakha/factory-connectors/linear-agent";
import { agentOptions, FakeLinear } from "./fake-agent.ts";

const { run: _fake, ...options } = agentOptions(new FakeLinear());
const executable = process.argv[2];
if (!executable) throw new Error("missing agent");
await linearAgentWorkSource({ ...options, agent: { ...options.agent, executable } }).health();
