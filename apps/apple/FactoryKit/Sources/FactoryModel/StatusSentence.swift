import Foundation

extension ItemStatus {
  /// Says the facts as the terminal says them. The words come from the terminal's code. Only the choice between them is
  /// made here, and a test holds it against the terminal's own answers.
  ///
  /// `openApprovals` is nil when the inbox could not be read in full. Then nothing says that nobody is needed.
  public init(
    _ facts: ItemFacts, openApprovals: Int?, askedAt: Date? = nil, at now: Date, clock: (Date) -> String = Clock.short
  ) {
    let (name, attention, values) = Self.situation(facts, openApprovals: openApprovals, at: now, clock: clock)
    let sentence = Words.sentences[name] ?? Words.Sentence(now: name, next: "")
    let filled = values.merging(["nobody": openApprovals == 0 ? Words.nobody : ""]) { value, _ in value }
    self.init(
      attention: attention,
      now: Self.fill(Self.unnamed.reduce(sentence.now) { $0.replacing($1, with: "") }, filled),
      next: Self.fill(sentence.next, filled),
      since: askedAt ?? facts.lastChange,
      offers: sentence.offers
    )
  }

  /// Where the terminal names a word that it doesn't know. That tells the owner nothing.
  private static let unnamed = [": {value}", " Reason: {reason}."]

  /// Puts each value in once. A value is somebody else's text and may itself look like a name in brackets.
  static func fill(_ template: String, _ values: [String: String]) -> String {
    var text = ""
    var rest = template[...]
    while let start = rest.firstIndex(of: "{"), let end = rest[start...].firstIndex(of: "}") {
      text += rest[..<start]
      text += values[String(rest[rest.index(after: start)..<end])] ?? ""
      rest = rest[rest.index(after: end)...]
    }
    return text + rest
  }

  private typealias Situation = (name: String, attention: Attention, values: [String: String])
  /// A worker that is off records nothing. After this long it is more likely off than busy.
  private static let beginsWithin: TimeInterval = 5 * 60

  private static func situation(
    _ facts: ItemFacts, openApprovals: Int?, at now: Date, clock: (Date) -> String
  ) -> Situation {
    if facts.waitsFor?.kind.word == "workflow_missing" { return ("workflowMissing", .stuck, [:]) }
    switch facts.state {
    case .known(let state):
      switch state {
      case .received, .triaging, .ready:
        guard let at = facts.lastChange else { return ("begins.unknown", .waiting, [:]) }
        return now.timeIntervalSince(at) < beginsWithin ? ("begins", .waiting, [:]) : ("begins.late", .stuck, [:])
      case .awaitingType: return ("noType", .needsYou, [:])
      case .running: return running(facts, openApprovals: openApprovals, at: now, clock: clock)
      case .paused: return ("paused", .needsYou, [:])
      case .parkedMigration, .parkedRuntime: return ("parked", .stuck, [:])
      case .stopping: return ("stopping", .waiting, [:])
      case .unknown: return ("unknown", .unknown, [:])
      case .delivered, .closed:
        if let reason = facts.endReason, reason.split(separator: ":").first == "workflow_end_unproven" {
          return ("delivered.unproven", .delivered, ["reason": reasonText(reason)])
        }
        return (facts.pullRequest.isMerged ? "delivered.merged" : "delivered", .delivered, [:])
      case .failed, .cancelled:
        let attention: Attention = state == .failed ? .failed : .cancelled
        guard let reason = facts.endReason else { return ("\(state.rawValue).unknown", attention, [:]) }
        return (state.rawValue, attention, ["reason": reasonText(reason)])
      }
    case .other(let word): return ("otherStatus", .unknown, ["value": word])
    }
  }

  private static func running(
    _ facts: ItemFacts, openApprovals: Int?, at now: Date, clock: (Date) -> String
  ) -> Situation {
    if let wait = waiting(facts, at: now, clock: clock) { return wait }
    if facts.pullRequest.isMerged { return ("merged", .working, [:]) }
    if let openApprovals, openApprovals > 0 { return ("approval", .needsYou, [:]) }
    switch facts.stage {
    case nil: return ("noStage", .unknown, [:])
    // An approval may wait that nobody can see.
    case "ship": return ("ship", openApprovals == nil ? .unknown : .working, [:])
    case .some(let stage): return agent(facts, stage: stage)
    }
  }

  private static func waiting(_ facts: ItemFacts, at now: Date, clock: (Date) -> String) -> Situation? {
    let isOver = facts.waitUntil.map { $0 <= now } ?? false
    let until = facts.waitUntil == nil ? "" : ".until"
    var values = facts.waitUntil.map { ["until": clock($0)] } ?? [:]
    let reason = facts.waitsFor?.reason
    let parts = reason?.split(separator: ":", omittingEmptySubsequences: false).map(String.init) ?? []
    switch facts.waitsFor?.kind {
    case .known(.runSlot): return ("slot", .waiting, [:])
    case .known(.checks) where isOver, .known(.codeHost) where isOver: break
    case .known(.checks) where parts.first == "ci_failed":
      let names = parts.dropFirst()
      values["names"] = names.joined(separator: ", ")
      return ("checkFailed\(names.isEmpty ? "" : ".named")\(until)", .needsYou, values)
    case .known(.checks):
      let named = parts.dropFirst().joined(separator: ":")
      values["names"] = named
      values["reason"] = reason
      let missing =
        switch parts.first {
        case nil: "plain"
        case "ci_never_started": "neverStarted"
        case "ci_check_missing": parts.count > 1 ? "missingNamed" : "missing"
        case "ci_only_skipped": "onlySkipped"
        default: "other"
        }
      return ("checks.\(missing)\(until)", .waiting, values)
    case .known(.codeHost): return ("codeHost\(until)", .waiting, values)
    case .other(let kind): return ("otherWait", .unknown, ["value": kind])
    // The stopped run says it, with what can be done.
    case .known(.resume), nil: break
    }
    return !facts.pullRequest.isMerged && isOver ? ("waitOver", .stuck, values) : nil
  }

  /// What the agent of the present step does. One that needs a person comes first, then one that is at work.
  private static func agent(_ facts: ItemFacts, stage: String) -> Situation {
    let known = ["implement", "validate", "review"].contains(stage) ? stage : "other"
    let tasks = facts.tasks ?? []
    let needsSomebody: [Open<ItemFacts.Phase>] = [
      .known(.awaitingInput), .known(.awaitingApproval), .known(.stopped),
    ]
    let task =
      tasks.first { $0.phase.map(needsSomebody.contains) ?? false } ?? tasks.first { $0.state == "running" }
      ?? tasks.first { $0.state.hasPrefix("waiting_") } ?? tasks.last
    // The owner chooses the direction of the research.
    if stage == "brief", task?.phase == .known(.completed) { return ("brief", .needsYou, [:]) }
    let (does, attention): (String, Attention) =
      switch task?.phase {
      case nil: task == nil ? ("none", .waiting) : ("unknown", .unknown)
      case .known(let phase):
        switch phase {
        case .requested, .admitting, .provisioning, .attached: ("preparing", .working)
        case .idle, .inTurn: ("working", .working)
        case .recovering: ("interrupted", .working)
        case .awaitingInput: ("question", .needsYou)
        case .awaitingApproval: ("permission", .needsYou)
        case .completed: ("finished", .waiting)
        case .stopping: ("stopping", .waiting)
        case .stopped: ("stopped", .needsYou)
        case .cancelled, .failed, .superseded: ("ended", .waiting)
        case .suspended, .unknown: ("unknown", .unknown)
        }
      case .other: ("unknown", .unknown)
      }
    return ("agent.\(known).\(does)", attention, ["stage": stage])
  }
}

/// What a stored reason means for the owner. The terminal shows the code with it, and this doesn't.
public func reasonText(_ code: String) -> String {
  let start = code.split(separator: ":", omittingEmptySubsequences: false).first.map(String.init) ?? code
  let text =
    Words.reasons[code] ?? Words.reasons[start] ?? Words.reasonFamilies.first { code.hasPrefix($0.start) }?.text
  return text ?? unknownReason
}
let unknownReason = "The reason given is not one that this app knows."
