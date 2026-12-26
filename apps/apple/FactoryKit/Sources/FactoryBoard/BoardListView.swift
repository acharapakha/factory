import FactoryModel
import FactoryTheme
import SwiftUI

/// Accessible sectioned list for iPhone, narrow Mac windows, large Dynamic Type sizes, and VoiceOver.
public struct BoardListView: View {
  @Environment(\.factoryTheme) private var theme
  @AccessibilityFocusState private var accessibleSelection: TicketKey?

  public let projection: BoardProjection
  @Binding public var selection: TicketKey?

  public init(projection: BoardProjection, selection: Binding<TicketKey?>) {
    self.projection = projection
    self._selection = selection
  }

  public init(
    board: ScreenState<Board>, queue: ScreenState<TicketQueue>, source: String? = nil,
    now: Date = Date(), selection: Binding<TicketKey?>
  ) {
    self.projection = BoardProjection.make(board: board, queue: queue, source: source, now: now)
    self._selection = selection
  }

  public var body: some View {
    Group {
      switch projection.phase {
      case .loading:
        ProgressView("Asking the factory…").frame(maxWidth: .infinity, maxHeight: .infinity)
      case .failed(let message):
        emptyState(title: "No answer", message: message, tone: .danger)
      case .noTracker:
        emptyState(
          title: "No ticket tracker",
          message: "This project has no ticket tracker that the factory can read.", tone: .neutral
        )
      case .noTicketsToDo:
        emptyState(
          title: "No tickets marked to do",
          message: "Not marked as to do (backlog and triage): \(projection.backlogText).", tone: .neutral
        )
      case .allDone:
        emptyState(
          title: "No tickets marked to do",
          message: "Nothing is waiting in \(projection.trackerName), and nobody is needed.", tone: .success
        )
      case .content:
        listContent
      }
    }
    .background(theme.background)
    .onChange(of: selection) { _, newValue in accessibleSelection = newValue }
  }

  private var listContent: some View {
    ScrollViewReader { proxy in
      List {
        Section { BoardSummaryStrip(projection: projection).plainRow() }
        if !projection.notices.isEmpty {
          Section("Status") {
            ForEach(projection.notices) {
              FactoryBanner(tone: $0.tone, title: $0.title, message: $0.message).plainRow()
            }
          }
        }
        if projection.isEmpty {
          Section {
            FactoryEmptyState(
              title: "No tickets shown",
              message: projection.isComplete ? "Which tickets are ready is unknown." : "There can be more tickets than were read.",
              tone: .neutral
            ).plainRow()
          }
        } else {
          ForEach(BoardColumn.allCases, id: \.self) { column in
            let cards = projection.columns[column.rawValue]
            if !cards.isEmpty {
              Section {
                ForEach(cards) { card in rowView(for: card).id(card.id).plainRow() }
              } header: {
                let suffix = !projection.isComplete && column.rawValue >= BoardColumn.ready.rawValue ? "+" : ""
                Text("\(column.title(isCurrent: projection.isCurrent)) (\(cards.count)\(suffix))")
                  .factoryFont(.captionStrong).foregroundStyle(theme.textSecondary)
              }
            }
          }
        }
      }
      .listStyle(.plain)
      .scrollContentBackground(.hidden)
      .onChange(of: selection) { _, newValue in if let newValue { proxy.scrollTo(newValue, anchor: .center) } }
    }
  }

  private func rowView(for card: BoardCard) -> some View {
    VStack(alignment: .leading, spacing: FactorySpacing.xs) {
      Button { selection = card.id } label: {
        FactoryCard(tone: card.tone, toneLabel: card.stateWord, padding: FactorySpacing.md, focused: selection == card.id) {
          HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
            Text(verbatim: card.id.rawValue).factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
            FactoryStateChip(card.stateWord, tone: card.tone)
            Spacer(minLength: 0)
            if let priority = card.priorityText { Text(priority).factoryFont(.caption).foregroundStyle(theme.textMuted) }
          }
          Text(verbatim: card.title).factoryFont(.bodyStrong).foregroundStyle(theme.textStrong).fixedSize(horizontal: false, vertical: true)
          if !card.summary.isEmpty {
            Text(card.summary).factoryFont(.detail).foregroundStyle(theme.textSecondary).fixedSize(horizontal: false, vertical: true)
          }
          if let circle = card.circleSentence {
            Text(circle).factoryFont(.detail).foregroundStyle(theme.text(.attention)).fixedSize(horizontal: false, vertical: true)
          }
          if !card.blockers.isEmpty {
            VStack(alignment: .leading, spacing: FactorySpacing.xs) {
              ForEach(card.blockers, id: \.key) { b in
                Text(verbatim: "• \(b.key.rawValue): \(b.says)")
                  .factoryFont(.caption).foregroundStyle(b.state == .look ? theme.text(.attention) : theme.textSecondary)
              }
            }
          }
          if !card.holdsUp.isEmpty {
            Text(verbatim: "Waiting for it: \(card.holdsUp.map(\.rawValue).joined(separator: ", "))")
              .factoryFont(.caption).foregroundStyle(theme.textMuted)
          }
        }
      }
      .buttonStyle(.plain)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(card.accessibilityDescription)
      .accessibilityAddTraits(selection == card.id ? .isSelected : [])
      .accessibilityFocused($accessibleSelection, equals: card.id)

      if let url = card.url {
        Link("Open \(card.id.rawValue) in \(projection.trackerName)", destination: url)
          .factoryFont(.captionStrong).foregroundStyle(theme.link).padding(.leading, FactorySpacing.sm)
      }
    }
  }

  private func emptyState(title: String, message: String, tone: FactoryTone) -> some View {
    ScrollView { FactoryEmptyState(title: title, message: message, tone: tone).padding(FactorySpacing.card) }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

struct BoardSummaryStrip: View {
  @Environment(\.factoryTheme) private var theme
  let projection: BoardProjection

  var body: some View {
    let more = projection.isComplete ? "" : "+"
    VStack(alignment: .leading, spacing: FactorySpacing.xs) {
      if let project = projection.projectName { Text(verbatim: project).factoryFont(.h3).foregroundStyle(theme.textStrong) }
      HStack(spacing: FactorySpacing.md) {
        if projection.isCurrent {
          FactoryStateChip("Ready: \(projection.readyCount)\(more)", tone: .success)
        } else if projection.wasReadyCount > 0 {
          FactoryStateChip("Were ready: \(projection.wasReadyCount)\(more)", tone: .neutral)
        }
        FactoryStateChip("Waiting: \(projection.waitingCount)\(more)", tone: .info)
        FactoryStateChip("In progress: \(projection.inProgressCount)", tone: .active)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

private extension View {
  func plainRow() -> some View {
    listRowInsets(EdgeInsets(top: 4, leading: 12, bottom: 4, trailing: 12))
      .listRowBackground(Color.clear).listRowSeparator(.hidden)
  }
}
