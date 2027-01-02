import type { Expansion } from "../schema.ts";
import { admission } from "./admission.ts";
import { allowQuestions } from "./allow-questions.ts";
import { approvals } from "./approvals.ts";
import { assemblies, earlierChangeResult } from "./assemblies.ts";
import { capacity } from "./capacity.ts";
import { channel } from "./channel.ts";
import { checkpoints } from "./checkpoints.ts";
import { citations } from "./citations.ts";
import { commandChannels } from "./command-channels.ts";
import { delegations } from "./delegations.ts";
import { deliveryWaits } from "./delivery-waits.ts";
import { effects, handledEffects, joinedEffects } from "./effects.ts";
import { factTime } from "./fact-time.ts";
import { handoffs } from "./handoffs.ts";
import { humanSteps } from "./human-steps.ts";
import { intakes } from "./intakes.ts";
import { items, takeoverResolution, takeovers } from "./items.ts";
import { lastRecorded } from "./last-recorded.ts";
import { platform } from "./platform.ts";
import { projectChanges } from "./project-changes.ts";
import { projects } from "./projects.ts";
import { question } from "./question.ts";
import { quota } from "./quota.ts";
import { relay } from "./relay.ts";
import { releases } from "./releases.ts";
import { remarkHandover } from "./remark-handover.ts";
import { remarkReach } from "./remark-reach.ts";
import { remarks } from "./remarks.ts";
import { reproductions } from "./reproductions.ts";
import { research } from "./research.ts";
import { runConversation } from "./run-conversation.ts";
import { runEnd } from "./run-end.ts";
import { evidenceInputs, runEvidence } from "./run-evidence.ts";
import { runOrder } from "./run-order.ts";
import { runOutline } from "./run-outline.ts";
import { runPlace } from "./run-place.ts";
import { runs } from "./runs.ts";
import { settings } from "./settings.ts";
import { sharedPlaces } from "./shared-places.ts";
import { ship } from "./ship.ts";
import { stageTurns } from "./stage-turns.ts";
import { stepReports } from "./step-reports.ts";
import { stepUp } from "./step-up.ts";
import { suggestions } from "./suggestions.ts";
import { talk } from "./talk.ts";
import { ticketChat } from "./ticket-chat.ts";
import { trackerUpdates } from "./tracker-updates.ts";
import { turnMeter } from "./turn-meter.ts";
import { turnUsage } from "./turn-usage.ts";
import { turnUsageBounds } from "./turn-usage-bounds.ts";
import { watchTiming } from "./watch-timing.ts";

export const migrations: readonly Expansion[] = [
  platform,
  settings,
  items,
  citations,
  approvals,
  stepUp,
  effects,
  runs,
  assemblies,
  channel,
  releases,
  capacity,
  ship,
  relay,
  runEvidence,
  intakes,
  projects,
  runEnd,
  runOrder,
  lastRecorded,
  factTime,
  turnUsage,
  commandChannels,
  remarks,
  quota,
  stageTurns,
  trackerUpdates,
  admission,
  talk,
  humanSteps,
  stepReports,
  turnMeter,
  research,
  reproductions,
  projectChanges,
  evidenceInputs,
  watchTiming,
  runOutline,
  delegations,
  handledEffects,
  checkpoints,
  deliveryWaits,
  question,
  allowQuestions,
  sharedPlaces,
  suggestions,
  earlierChangeResult,
  joinedEffects,
  takeovers,
  ticketChat,
  remarkHandover,
  takeoverResolution,
  remarkReach,
  handoffs,
  runConversation,
  turnUsageBounds,
  runPlace,
];
