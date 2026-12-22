// The time-skipping server doesn't suggest continuation on short histories. Supply the same
// runtime hint during execution and replay, without adding a test input to the workflow.
import { validateHumanReportRef, validateStepNotificationRequest } from "@acharapakha/factory-contracts";
import { getExternalWorkflowHandle, type WorkflowInterceptors, workflowInfo } from "@temporalio/workflow";

export function interceptors(): WorkflowInterceptors {
  let suggested = false;
  return {
    inbound: [
      {
        async execute(input, next) {
          const { continuedFromExecutionRunId, workflowId, memo } = workflowInfo();
          const report = memo?.resumeReport;
          // Deliver before the resumed workflow installs its handlers.
          if (continuedFromExecutionRunId && validateHumanReportRef(report))
            await getExternalWorkflowHandle(workflowId).signal("humanDesk.reportReceived.v1", report);
          return next(input);
        },
      },
    ],
    outbound: [
      {
        async scheduleActivity(input, next) {
          const answer = await next(input);
          const info = workflowInfo();
          const notice = input.args[0];
          const scenario = info.memo?.scenario;
          if (
            (validateStepNotificationRequest(notice) && scenario === `continue-${notice.notice}`) ||
            (scenario === "continue-verification_delayed" &&
              info.continuedFromExecutionRunId &&
              input.activityType === "humanDesk.observeStep.v1")
          )
            suggested = true;
          if (suggested) Object.assign(info, { continueAsNewSuggested: true });
          return answer;
        },
      },
    ],
  };
}
