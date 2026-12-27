import FactoryModel
import FactoryTheme
import SwiftUI

/// All that a ticket says, before work on it is started: what the agents get, word for word. Somebody else wrote it, so
/// each part stands beside a line and under the name of what it is. What is different since the last look comes first.
public struct TicketTextView: View {
  @Environment(\.factoryTheme) private var theme
  private let text: TicketText
  private let changes: [String]
  public init(_ text: TicketText, changes: [String]) { (self.text, self.changes) = (text, changes) }

  public var body: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.md) {
      if !changes.isEmpty {
        VStack(alignment: .leading, spacing: FactorySpacing.xs) {
          Text("The ticket has changed since you read it.").factoryFont(.bodyStrong)
            .foregroundStyle(theme.text(.attention)).accessibilityAddTraits(.isHeader)
          ForEach(Array(changes.enumerated()), id: \.offset) { lines($1) }
        }
      }
      OutsideTitleView(text.outsideTitle, .bodyStrong)
      part("Ticket description", text.description.isEmpty ? nil : text.description)
      ForEach(Array(text.comments.enumerated()), id: \.offset) { part("Comment \($0 + 1) of \(text.comments.count)", $1) }
    }
  }
  private func part(_ name: String, _ words: String?) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(words == nil ? "\(name): none" : name).factoryFont(.caption).foregroundStyle(theme.textSecondary)
      if let words {
        lines(words).padding(.leading, FactorySpacing.md)
          .overlay(alignment: .leading) { Rectangle().fill(theme.borderControl).frame(width: 2).accessibilityHidden(true) }
      }
    }
  }
  /// Each line for itself: one text of many thousand lines would be laid out anew at every step.
  private func lines(_ text: String) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(text.split(separator: "\n", omittingEmptySubsequences: false).enumerated()), id: \.offset) {
        Text(verbatim: $1.isEmpty ? " " : String($1)).factoryFont(.body).foregroundStyle(theme.textStrong)
          .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
      }
    }
  }
}
