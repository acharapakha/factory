import type { launch, runBounded, runBriefly } from "@acharapakha/factory-platform/host-program";
import type { runToEnd } from "@acharapakha/factory-platform/host-program/check";

/** The platform starts the program differently for turns, short queries and the isolation check. */
export interface AgyHost {
  readonly launch: typeof launch;
  readonly runBounded: typeof runBounded;
  readonly runBriefly: typeof runBriefly;
  readonly runToEnd: typeof runToEnd;
  readonly canRun: (path: string) => Promise<boolean>;
  readonly pathMissing: (path: string) => Promise<boolean>;
  readonly env: Readonly<NodeJS.ProcessEnv>;
  readonly home: string;
}
