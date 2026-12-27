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
    self.projection = projection; self._selection = selection
  }

  public var body: some View {
    Group {
      switch projection.phase {
      case .loading: ProgressView("Asking the factory…").frame(maxWidth: .infinity, maxHeight: .infinity)
      case .failed(let msg): emptyState("No answer", msg, .danger)
      case .noTracker: emptyState("No ticket tracker", "This project has no ticket tracker that the factory can read.", .neutral)
      case .noTicketsToDo: emptyState("No tickets marked to do", "Not marked as to do (backlog and triage): \(projection.backlogText).", .neutral)
      case .allDone: emptyState("No tickets marked to do", "Nothing is waiting in \(projection.trackerName), and nobody is needed.", .success)
      case .content: listContent
      }
    }
    .background(theme.background)
    .onChange(of: selection) { _, newValue in if newValue == nil { accessibleSelection = nil } }
  }

  private var listContent: some View {
    ScrollViewReader { proxy in
      List {
        Section { BoardSummaryStrip(projection: projection).plainRow() }
        if !projection.notices.isEmpty {
          Section("Status") {
            ForEach(projection.notices) { FactoryBanner(tone: $0.tone, title: $0.title, message: $0.message).plainRow() }
          }
        }
        if projection.isEmpty {
          Section {
            let msg = projection.isComplete ? "Which tickets are ready is unknown." : "There can be more tickets than were read."
            FactoryEmptyState(title: "No tickets shown", message: msg, tone: .neutral).plainRow()
          }
        } else {
          ForEach(BoardColumn.allCases, id: \.self) { column in
            let cards = projection.columns[column.rawValue]
            if !cards.isEmpty {
              Section {
                ForEach(cards) { card in rowView(for: card).id(card.id).plainRow() }
              } header: {
                Text("\(column.title(isCurrent: projection.isCurrent)) (\(projection.countText(for: column)))")
                  .factoryFont(.captionStrong).foregroundStyle(theme.textSecondary)
              }
            }
          }
        }
      }
      .listStyle(.plain)
      .scrollContentBackground(.hidden)
      .onChange(of: selection, initial: true) { _, _ in
        if let target = selection, projection.cardsByID[target] != nil {
          accessibleSelection = target
          proxy.scrollTo(target, anchor: .center)
        }
      }
    }
  }

  private func rowView(for card: BoardCard) -> some View {
    VStack(alignment: .leading, spacing: FactorySpacing.xs) {
      Button { selection = card.id } label: {
        FactoryCard(tone: card.tone, toneLabel: card.stateWord, padding: FactorySpacing.md, focused: selection == card.id) {
          ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) { cardMeta(card, horizontal: true) }
            VStack(alignment: .leading, spacing: FactorySpacing.xs) { cardMeta(card, horizontal: false) }
          }
          Text(verbatim: card.title).factoryFont(.bodyStrong).foregroundStyle(theme.textStrong).fixedSize(horizontal: false, vertical: true)
          if !card.summary.isEmpty {
            Text(card.summary).factoryFont(.detail).foregroundStyle(theme.textSecondary).fixedSize(horizontal: false, vertical: true)
          }
          if let note = card.ticketNote {
            Text(note).factoryFont(.detailStrong).foregroundStyle(theme.textStrong)
            if let priority = card.priorityText { Text(priority).factoryFont(.caption).foregroundStyle(theme.textMuted) }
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
        Link(card.linkLabel(in: projection.trackerName), destination: url)
          .factoryFont(.captionStrong).foregroundStyle(theme.link).padding(.leading, FactorySpacing.sm)
      }
    }
  }

  @ViewBuilder private func cardMeta(_ card: BoardCard, horizontal: Bool) -> some View {
    Group {
      Text(verbatim: card.id.rawValue).factoryFont(.codeSmall).foregroundStyle(theme.textSecondary)
      FactoryStateChip(card.stateWord, tone: card.tone)
      if horizontal { Spacer(minLength: 0) }
      if card.ticketNote == nil, let priority = card.priorityText { Text(priority).factoryFont(.caption).foregroundStyle(theme.textMuted) }
    }
    .fixedSize(horizontal: horizontal, vertical: !horizontal)
  }

  private func emptyState(_ title: String, _ message: String, _ tone: FactoryTone) -> some View {
    ScrollView { FactoryEmptyState(title: title, message: message, tone: tone).padding(FactorySpacing.card) }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}

struct BoardSummaryStrip: View {
  @Environment(\.factoryTheme) private var theme
  let projection: BoardProjection

  var body: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.xs) {
      if let project = projection.projectName { Text(verbatim: project).factoryFont(.h3).foregroundStyle(theme.textStrong) }
      ViewThatFits(in: .horizontal) {
        HStack(spacing: FactorySpacing.md) { chips(singleLine: true) }
        VStack(alignment: .leading, spacing: FactorySpacing.xs) { chips(singleLine: false) }
      }
      if let hold = projection.startHold {
        Text(verbatim: "No ready ticket can be started now. \(hold)").factoryFont(.detail).foregroundStyle(theme.text)
          .fixedSize(horizontal: false, vertical: true)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  @ViewBuilder private func chips(singleLine: Bool) -> some View {
    let more = projection.isComplete ? "" : "+"
    Group {
      if projection.isCurrent { FactoryStateChip("Ready: \(projection.readyCount)\(more)", tone: .success) }
      else if projection.wasReadyCount > 0 { FactoryStateChip("Were ready: \(projection.wasReadyCount)\(more)", tone: .neutral) }
      FactoryStateChip("Waiting: \(projection.waitingCount)\(more)", tone: .info)
      FactoryStateChip("In progress: \(projection.countText(for: .inProgress))", tone: .active)
      if projection.backlogCount > 0 || !projection.isBacklogComplete {
        FactoryStateChip("Backlog: \(projection.backlogCount)\(projection.isBacklogComplete ? "" : "+")", tone: .neutral)
      }
    }
    .fixedSize(horizontal: singleLine, vertical: !singleLine)
  }
}

private extension View {
  func plainRow() -> some View {
    listRowInsets(EdgeInsets(top: 4, leading: 12, bottom: 4, trailing: 12)).listRowBackground(Color.clear).listRowSeparator(.hidden)
  }
}
