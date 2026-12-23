import type { ImplementedActivity } from "@acharapakha/factory-contracts";
import type { ActivityName } from "@acharapakha/factory-contracts/temporal";

/**
 * The host activities this runner runs. A feature that implements some adds them here.
 * While the list is empty the runner refuses to start.
 */
export const hostActivities: readonly ImplementedActivity[] = [];

/**
 * Every activity the workflows call on a host's queue. The runner refuses to start while one of them is not in the
 * list above. The charters of the workflows' features declare the calls, and a test compares the two.
 */
export const calledActivities: readonly ActivityName[] = [
  "session.pollQuota.v1",
  "session.provision.v1",
  "session.readJournal.v1",
  "session.runTurn.v1",
  "session.teardown.v1",
];
