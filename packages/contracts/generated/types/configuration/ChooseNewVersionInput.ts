export interface ChooseNewVersionInput {
  requestId: string;
  choice: "now" | "once-idle" | "cancel";
}
