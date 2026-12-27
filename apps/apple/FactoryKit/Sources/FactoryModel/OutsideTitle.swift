import Foundation

/// The title of a ticket or a pull request. Somebody else wrote it, so it can read like a statement of the factory. A
/// screen shows it only in quotation marks and with where it comes from.
public struct OutsideTitle: Hashable, Sendable {
  public enum Source: Hashable, Sendable { case ticket, pullRequest }
  public let text: String
  public let source: Source
  public init(_ text: String, from source: Source) { (self.text, self.source) = (text, source) }

  public var quoted: String { inQuotes(text) }
  public var sourceText: String {
    switch source {
    case .ticket: "Ticket title"
    case .pullRequest: "Pull request title"
    }
  }
  /// For a place that has room for one line only.
  public var line: String { "\(sourceText): \(quoted)" }
}

/// Text from outside in quotation marks that it can't close itself, much like the factory's own lines have it.
/// A long one keeps its line ends.
func inQuotes(_ text: String, isLong: Bool = false) -> String {
  let shown = isLong ? writtenLines(text) : written(text)
  return "\"\(shown.replacing("\"", with: "\\\""))\""
}

extension ApprovalSummary {
  public var outsideTitle: OutsideTitle { .init(title, from: .pullRequest) }
}
extension ApprovalCard {
  public var outsideTitle: OutsideTitle { .init(title, from: .pullRequest) }
}
extension ItemRecord {
  /// Nil when the factory has none.
  public var outsideTitle: OutsideTitle? { title.map { .init($0, from: .ticket) } }
}
extension WorkItem {
  public var outsideTitle: OutsideTitle? { record.outsideTitle }
}
extension TicketQueue.Ticket {
  public var outsideTitle: OutsideTitle { .init(title, from: .ticket) }
}
extension TicketText {
  public var outsideTitle: OutsideTitle { .init(title, from: .ticket) }
}
