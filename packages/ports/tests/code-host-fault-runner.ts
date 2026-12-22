// Invoked in a child `node --test` process by code-host.test.ts to run the conformance suite against one faulty connector.

import { codeHostConformance } from "@acharapakha/factory-ports/code-host/conformance";
import { isFaultyConnectorName, openReferenceCodeHost } from "./code-host-harness.ts";

const fault = process.env.CODE_HOST_FAULT;
if (!isFaultyConnectorName(fault)) {
  throw new Error(`CODE_HOST_FAULT must name a known faulty connector, got ${String(fault)}`);
}

codeHostConformance(`faulty:${fault}`, () => openReferenceCodeHost(fault));
