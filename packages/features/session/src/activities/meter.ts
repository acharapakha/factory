import { decideTurnSpend } from "@acharapakha/factory-domain/usage";
import { type MeterRequest, type ProjectContext, recordTurnAdmission } from "@acharapakha/factory-platform-db";

export function meterTurn(context: ProjectContext, request: MeterRequest) {
  return recordTurnAdmission(context, request, decideTurnSpend);
}
