import Foundation

/// Something the owner wants done. It keeps its ID when it is sent again, so that it is done at most once.
public struct FactoryCommand: Identifiable, Hashable, Sendable {
  public enum Action: Hashable, Sendable {
    /// `code` is the one-time code where the factory asks for one.
    case approve(ApprovalID, digest: Digest, code: String?)
    case reject(ApprovalID, digest: Digest, reason: String)
    case resume(ItemID)
    case cancel(ItemID, reason: String?)
  }
  public let id: UUID
  public let action: Action
  public init(_ action: Action, id: UUID = UUID()) {
    self.id = id
    self.action = action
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
  case decidedElsewhere
  case wrongCode
  /// This login may not do it.
  case notAllowed
  /// The factory or this app can't do it yet.
  case notOffered
  /// It surely never left this device.
  case notSent(SourceProblem)
  case other(code: String)
}

/// The way of a command. It changes only through `apply`.
public enum CommandState: Hashable, Sendable {
  case ready
  case sending(FactoryCommand)
  case accepted(FactoryCommand)
  /// It may have arrived. Only the same command may be sent again.
  case answerUnknown(FactoryCommand)
  case done(FactoryCommand)
  case refused(FactoryCommand, Refusal)

  public enum Event: Hashable, Sendable {
    case send(FactoryCommand)
    case answered(CommandAnswer)
    case noAnswer
    case sendAgain
    /// The owner has seen how it ended.
    case dismiss
  }

  /// Returns false, and changes nothing, for what can't happen in this state: so nothing is sent twice.
  @discardableResult
  public mutating func apply(_ event: Event) -> Bool {
    switch (self, event) {
    case (.ready, .send(let command)), (.answerUnknown(let command), .sendAgain): self = .sending(command)
    case (.sending(let command), .answered(let answer)), (.accepted(let command), .answered(let answer)),
      (.answerUnknown(let command), .answered(let answer)):
      self =
        switch answer {
        case .accepted: .accepted(command)
        case .done: .done(command)
        case .refused(let refusal): .refused(command, refusal)
        }
    case (.sending(let command), .noAnswer): self = .answerUnknown(command)
    case (.done, .dismiss), (.refused, .dismiss): self = .ready
    default: return false
    }
    return true
  }

  public var command: FactoryCommand? {
    switch self {
    case .ready: nil
    case .sending(let command), .accepted(let command), .answerUnknown(let command), .done(let command),
      .refused(let command, _):
      command
    }
  }
}
