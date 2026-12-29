import { decideTurnSpend, type ModelPrice } from "@acharapakha/factory-domain/usage";
import { type MeterRequest, type ProjectContext, recordTurnAdmission } from "@acharapakha/factory-platform-db";

export function meterTurn(context: ProjectContext, request: MeterRequest, models: readonly ModelPrice[]) {
  return recordTurnAdmission(context, request, (proposal, earlier) => decideTurnSpend(proposal, earlier, models));
}
