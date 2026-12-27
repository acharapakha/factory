import Foundation

/// The question for one yes. `FactoryDesk` makes it from what is shown at that moment, and sends only what still is so.
public struct Confirmation: Identifiable, Equatable, Sendable {
  public enum What: Hashable, Sendable {
    case command(FactoryCommand.Kind)
    /// To stop asking about something that was sent.
    case giveUp
  }
  /// What the owner says yes to. The confirmation shows this and nothing newer.
  public enum Facts: Equatable, Sendable {
    /// With the lines that have to stand beside the button.
    case request(Digest, [ApprovalCard.Line])
    case item(ItemRecord)
    case ticket(TicketQueue.Ticket)
    case sent(FactoryCommand)
  }
  public enum Readiness: Equatable, Sendable {
    /// The factory is asked how an approval has to be confirmed, or what the ticket says.
    case asking
    /// It gave no answer, and it is not asked again by itself. A new confirmation asks anew.
    case failed(SourceProblem)
    /// `needsCode` asks for a one-time code from the owner's authenticator.
    case ready(needsCode: Bool)
  }
  public let id = UUID()
  public let what: What
  public let subject: FactoryCommand.Subject
  public let facts: Facts
  public internal(set) var readiness: Readiness
  /// Whether all that has to be read before this very yes was on the screen. An approval and a start ask for that.
  public internal(set) var isRead: Bool
  /// What the ticket says that is to be started. Nil until the factory has said it.
  public internal(set) var text: TicketText?
  /// What is different since the owner has read this ticket before.
  public internal(set) var changes: [String] = []
  /// Why the button is off as long as that is not so.
  public static let unreadText = "First read to the end what stands above. The button works when all of it was on the screen."

  /// Whether the button works with this code or reason.
  public func isComplete(_ words: String) -> Bool {
    guard isRead, case .ready(let needsCode) = readiness else { return false }
    return !Self.trimmed(words).isEmpty || !(needsCode || what == .command(.reject))
  }

  static func trimmed(_ words: String) -> String { words.trimmingCharacters(in: .whitespacesAndNewlines) }
  func action(_ words: String) -> FactoryCommand.Action? {
    let words = Self.trimmed(words)
    let given = words.isEmpty ? nil : words
    return switch (what, subject, facts) {
    case (.command(.approve), .approval(let id), .request(let digest, _)):
      .approve(id, digest: digest, code: readiness == .ready(needsCode: true) ? given : nil)
    case (.command(.reject), .approval(let id), .request(let digest, _)): .reject(id, digest: digest, reason: words)
    case (.command(.withdraw), .approval(let id), .request(let digest, _)): .withdraw(id, digest: digest)
    case (.command(.start), _, .ticket(let ticket)): .start(ticket.key, seen: ticket, revision: text?.revision)
    case (.command(.resume), _, .item(let item)): .resume(item.id, seen: item.version)
    case (.command(.cancel), _, .item(let item)): .cancel(item.id, seen: item.version, reason: given)
    default: nil
    }
  }
}
