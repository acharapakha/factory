import type { NewVersion } from "../configuration/NewVersion.ts";

export interface ChooseNewVersionResult {
  requestId: string;
  answer: NewVersion;
}
