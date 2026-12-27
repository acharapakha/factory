import Foundation

/// What a ticket says: all of it that an agent gets when work starts. Somebody else wrote it.
public struct TicketText: Hashable, Sendable {
  public let title: String
  public let description: String
  /// The oldest first.
  public let comments: [String]
  /// Names exactly this text. The factory starts this one or none.
  public let revision: String
  public init(title: String, description: String, comments: [String], revision: String) {
    self.title = title
    self.description = description
    self.comments = comments
    self.revision = revision
  }

  /// What is different from what the owner read before, a sentence for each. Empty for the same text.
  func changes(since old: TicketText) -> [String] {
    if revision == old.revision { return [] }
    var changes: [String] = []
    if title != old.title { changes.append("The title was \(inQuotes(old.title)).") }
    if description != old.description {
      changes.append("The description is different. \(Self.difference(old.description, description))")
    }
    for (index, comment) in comments.enumerated() {
      let before = old.comments.indices.contains(index) ? old.comments[index] : nil
      if let before, before != comment {
        changes.append("Comment \(index + 1) is different. \(Self.difference(before, comment))")
      } else if before == nil {
        changes.append("Comment \(index + 1) is new.")
      }
    }
    if comments.count < old.comments.count {
      changes.append("There were \(old.comments.count) comments, and now there are \(comments.count).")
    }
    // A comment can have been replaced by another one with the same words.
    return changes.isEmpty ? ["Something about it changed that its text doesn't show."] : changes
  }
  /// The lines between those that both begin and end with.
  private static func difference(_ old: String, _ new: String) -> String {
    let (before, now) = (
      old.split(separator: "\n", omittingEmptySubsequences: false),
      new.split(separator: "\n", omittingEmptySubsequences: false)
    )
    let start = zip(before, now).prefix { $0 == $1 }.count
    let end = zip(before.dropFirst(start).reversed(), now.dropFirst(start).reversed()).prefix { $0 == $1 }.count
    func middle(_ lines: [Substring]) -> String {
      let text = lines[start..<lines.count - end].joined(separator: "\n")
      return text.isEmpty ? "nothing" : inQuotes(text, isLong: true)
    }
    return "Before, it said \(middle(before)) where it now says \(middle(now))."
  }
}

public enum TicketAnswer: Hashable, Sendable {
  case text(TicketText)
  /// The tracker gives no text that could be started now.
  case refused(reason: String)
}

extension TicketQueue.Ticket {
  /// What the queue says differently than before, apart from the words of the ticket.
  func changes(since old: Self) -> [String] {
    [
      priority == old.priority ? nil : "Its priority has changed.",
      dependsOn == old.dependsOn ? nil : "The tickets that it depends on have changed.",
    ].compactMap(\.self)
  }
}
