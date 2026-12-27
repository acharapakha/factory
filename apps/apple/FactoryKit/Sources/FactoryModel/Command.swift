import Foundation

/// Something the owner wants done. The factory knows it by its ID, so what became of it can be asked for later.
public struct FactoryCommand: Identifiable, Hashable, Sendable {
  public enum Action: Hashable, Sendable {
    /// `code` is the one-time code where the factory asks for one.
    case approve(ApprovalID, digest: Digest, code: String?)
    case reject(ApprovalID, digest: Digest, reason: String)
    /// Takes an approval back, as long as nothing was done under it.
    case withdraw(ApprovalID, digest: Digest)
    /// The next three carry what the owner saw. When it is no longer so, or is nil, nothing is sent: `notAsShown`. It is
    /// nil in a command from before this start of the app, for a note doesn't hold it.
    /// `revision` names the text that the owner has read, and the factory starts no other.
    case start(TicketKey, seen: TicketQueue.Ticket?, revision: String?)
    case resume(ItemID, seen: ItemVersion?)
    case cancel(ItemID, seen: ItemVersion?, reason: String?)
  }
  public enum Kind: String, CaseIterable, Sendable { case approve, reject, withdraw, start, resume, cancel }
  /// What a command is about. Only one at a time is under way for each.
  public enum Subject: Hashable, Sendable {
    case approval(ApprovalID)
    case ticket(TicketKey)
    case item(ItemID)
  }
  public let id: UUID
  public let action: Action
  public init(_ action: Action, id: UUID = UUID()) {
    self.id = id
    self.action = action
  }
}

extension FactoryCommand.Action {
  public var kind: FactoryCommand.Kind {
    switch self {
    case .approve: .approve
    case .reject: .reject
    case .withdraw: .withdraw
    case .start: .start
    case .resume: .resume
    case .cancel: .cancel
    }
  }
  public var subject: FactoryCommand.Subject {
    switch self {
    case .approve(let id, _, _), .reject(let id, _, _), .withdraw(let id, _): .approval(id)
    case .start(let ticket, _, _): .ticket(ticket)
    case .resume(let id, _), .cancel(let id, _, _): .item(id)
    }
  }
}

extension FactoryCommand.Action {
  /// Nil for what is not about a request.
  public var digest: Digest? {
    switch self {
    case .approve(_, let digest, _), .reject(_, let digest, _), .withdraw(_, let digest): digest
    case .start, .resume, .cancel: nil
    }
  }
}

public enum CommandAnswer: Hashable, Sendable {
  /// The factory keeps it. Whether it is done follows.
  case accepted
  case done
  case refused(Refusal)
}

public enum Refusal: Hashable, Sendable {
  /// The request is no longer the one that was read.
  case changed
  /// The item or the ticket is no longer what the owner saw.
  case notAsShown
  case decidedElsewhere
  case wrongCode
  /// This login may not do it.
  case notAllowed
  /// The factory or this app can't do it yet.
  case notOffered
  /// The time to confirm an approval is over, or another confirmation has replaced it.
  case confirmationOver
  /// An earlier command about the same thing is not settled.
  case earlierUnsettled
  /// This device could not note the command, so it didn't send it.
  case notSaved
  /// It surely never left this device.
  case notSent(SourceProblem)
  case other(code: String)
}

/// The way of a command. It changes only through `apply`, and it is sent once: after a lost answer the factory is only
/// asked what became of it. What comes back names the command, so a late answer to one never settles another.
public enum CommandState: Hashable, Sendable {
  public enum Unresolved: Hashable, Sendable {
    /// The factory gives this login no receipt. It says the same when there is none and when it may not be seen.
    case notKnown
    /// Nobody could be asked.
    case notAsked(SourceProblem)
  }
  case ready
  case sending(FactoryCommand)
  /// The factory has it. `unresolved` says why the last question about its end told nothing.
  case accepted(FactoryCommand, unresolved: Unresolved? = nil)
  /// It may have arrived. The factory is about to be asked.
  case answerUnknown(FactoryCommand)
  /// Asking didn't tell either. It is asked again, until the owner gives up on it.
  case unresolved(FactoryCommand, Unresolved)
  case done(FactoryCommand)
  case refused(FactoryCommand, Refusal)

  public enum Event: Hashable, Sendable {
    case send(FactoryCommand)
    /// One from before, whose end nobody has seen.
    case found(FactoryCommand)
    case answered(FactoryCommand.ID, CommandAnswer)
    case noAnswer(FactoryCommand.ID)
    case unresolved(FactoryCommand.ID, Unresolved)
    /// The owner has seen how it ended.
    case dismiss
    /// The owner no longer waits for the answer. This doesn't say that nothing was done.
    case giveUp

    fileprivate var about: FactoryCommand.ID? {
      switch self {
      case .answered(let id, _), .noAnswer(let id), .unresolved(let id, _): id
      case .send, .found, .dismiss, .giveUp: nil
      }
    }
  }

  /// Returns false, and changes nothing, for what can't happen in this state: so nothing is sent twice.
  @discardableResult
  public mutating func apply(_ event: Event) -> Bool {
    if let id = event.about, id != command?.id { return false }
    switch (self, event) {
    case (.ready, .send(let command)): self = .sending(command)
    case (.ready, .found(let command)): self = .answerUnknown(command)
    case (.sending(let command), .answered(_, let answer)),
      (.accepted(let command, _), .answered(_, let answer)),
      (.answerUnknown(let command), .answered(_, let answer)),
      (.unresolved(let command, _), .answered(_, let answer)):
      self =
        switch answer {
        case .accepted: .accepted(command)
        case .done: .done(command)
        case .refused(let refusal): .refused(command, refusal)
        }
    case (.sending(let command), .noAnswer): self = .answerUnknown(command)
    case (.answerUnknown(let command), .unresolved(_, let why)),
      (.unresolved(let command, _), .unresolved(_, let why)):
      self = .unresolved(command, why)
    // A question without an answer takes nothing back that the factory has said.
    case (.accepted(let command, _), .unresolved(_, let why)): self = .accepted(command, unresolved: why)
    case (.done, .dismiss), (.refused, .dismiss), (.accepted, .giveUp), (.unresolved, .giveUp): self = .ready
    default: return false
    }
    return true
  }

  public var command: FactoryCommand? {
    switch self {
    case .ready: nil
    case .sending(let command), .accepted(let command, _), .answerUnknown(let command), .unresolved(let command, _),
      .done(let command), .refused(let command, _):
      command
    }
  }
  /// It was sent, and nobody knows its end yet.
  public var isUnsettled: Bool {
    switch self {
    case .sending, .accepted, .answerUnknown, .unresolved: true
    case .ready, .done, .refused: false
    }
  }
  /// The owner may stop waiting. Before the factory was asked, the note on this device is all that knows of the command.
  public var canGiveUp: Bool {
    switch self {
    case .accepted, .unresolved: true
    case .ready, .sending, .answerUnknown, .done, .refused: false
    }
  }
}
