import { patched } from "@temporalio/workflow";

export const excludeStops = () => patched("exclude-factory-stops");
export const replacePreparation = () => patched("replace-interrupted-preparation");
