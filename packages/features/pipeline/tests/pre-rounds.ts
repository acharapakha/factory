import type { WorkflowInterceptorsFactory } from "@temporalio/workflow";
import { getActivator } from "@temporalio/workflow/lib/global-attributes.js";

// Generate histories without the rounds marker and let the SDK handle the patch normally on replay.
export const interceptors: WorkflowInterceptorsFactory = () => ({
  inbound: [
    {
      execute(input, next) {
        const activator = getActivator();
        const patch = activator.patchInternal.bind(activator);
        activator.patchInternal = (id, deprecated, groups) =>
          id === "same-item-rounds" && !activator.info.unsafe.isReplaying ? false : patch(id, deprecated, groups);
        return next(input);
      },
    },
  ],
});
