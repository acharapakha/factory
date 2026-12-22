// Runs one fault scenario in a fresh process, as a worker would, and prints what happened, one
// line per step. Steps come from argv:
//   start        startFaults with a handler that prints "fired <name>"
//   start-kill   startFaults with the default action
//   hit:<name>   faultPoint(name);   hit-all   every registered point, in order
//   env:<value>  set NODE_ENV (env:- unsets it)
import { FAULT_POINTS, type FaultPointName, faultPoint } from "@acharapakha/factory-platform/fault-hook";
import { startFaults } from "@acharapakha/factory-testkit";

const isPoint = (value: string): value is FaultPointName => FAULT_POINTS.some((p) => p === value);

for (const step of process.argv.slice(2)) {
  if (step === "start" || step === "start-kill") {
    try {
      if (step === "start") startFaults({ onTrigger: (name) => console.log(`fired ${name}`) });
      else startFaults();
      console.log("started");
    } catch (error) {
      console.log(`refused: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else if (step === "hit-all") {
    for (const name of FAULT_POINTS) faultPoint(name);
  } else if (step.startsWith("hit:")) {
    const name = step.slice(4);
    if (!isPoint(name)) throw new Error(`scenario: ${name} is not a fault point`);
    faultPoint(name);
  } else if (step.startsWith("env:")) {
    const value = step.slice(4);
    if (value === "-") delete process.env.NODE_ENV;
    else process.env.NODE_ENV = value;
  } else throw new Error(`scenario: unknown step ${step}`);
}
console.log("exited");
