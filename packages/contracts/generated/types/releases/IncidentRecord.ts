import type { Id } from "../common/Id.ts";

/**
 * The result of releases.recordIncident.v1: the incident and its one deduplicated notification.
 */
export interface IncidentRecord {
  incidentId: Id;
  notificationRef: Id;
}
