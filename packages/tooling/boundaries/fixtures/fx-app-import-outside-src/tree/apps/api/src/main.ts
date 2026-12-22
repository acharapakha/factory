// Logic parked in the test folder and run by the process.
import { decide } from "../tests/decide.ts";
import { bindFlow } from "./bindings/flow.ts";

process.stdout.write(`bound ${bindFlow().length} ${decide()}\n`);
