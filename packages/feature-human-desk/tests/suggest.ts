// The time-skipping server doesn't suggest continuation on short histories. Supply the same
// runtime hint during execution and replay, without adding a test input to the workflow.
import { validateStepNotificationRequest } from "@acharapakha/factory-contracts";
import { type WorkflowInterceptors, workflowInfo } from "@temporalio/workflow";

export function interceptors(): WorkflowInterceptors {
  let suggested = false;
  return {
    outbound: [
      {
        async scheduleActivity(input, next) {
          const answer = await next(input);
          const info = workflowInfo();
          const notice = input.args[0];
          if (
            !info.continuedFromExecutionRunId &&
            validateStepNotificationRequest(notice) &&
            info.memo?.scenario === `continue-${notice.notice}`
          )
            suggested = true;
          if (suggested) Object.assign(info, { continueAsNewSuggested: true });
          return answer;
        },
      },
    ],
  };
}
