import FactoryModel
import FactoryTheme
import SwiftUI

struct BoardTicketGroups {
  let started: [TicketQueue.Ticket]
  let ready: [TicketQueue.Ticket]
  let blocked: [TicketQueue.Ticket]

  init(_ tickets: [TicketQueue.Ticket]) {
    started = tickets.filter(\.isStarted)
    ready = tickets.filter { !$0.isStarted && $0.isReady }
    blocked = tickets.filter { !$0.isStarted && !$0.isReady }
  }

  static func dependencySentence(for ticket: TicketQueue.Ticket) -> (text: String, tone: FactoryTone)? {
    let blockers = ticket.dependsOn.filter(\.holdsUp)
    guard !blockers.isEmpty else { return nil }
    var tone: FactoryTone = .neutral
    let parts = blockers.map { dep -> String in
      switch dep.state {
      case .known(.open): return dep.key.rawValue
      case .known(.cancelled):
        tone = .danger
        return "\(dep.key.rawValue) (cancelled)"
      case .known(.unknown):
        if tone != .danger { tone = .attention }
        return "\(dep.key.rawValue) (state unknown)"
      case .known(.closed): return dep.key.rawValue
      case .other(let word):
        if tone != .danger { tone = .attention }
        return "\(dep.key.rawValue) (\(word))"
      }
    }
    return ("Waits for \(parts.joined(separator: ", ")).", tone)
  }
}

/// Stand-in for `FactoryBoard`. Replace this view's body when the board picture joins.
struct BoardPictureSlot: View {
  @Environment(\.factoryTheme) private var theme
  let groups: BoardTicketGroups
  let board: Board?

  @State private var expanded: Set<String> = []
  private static let cap = 10

  init(tickets: [TicketQueue.Ticket], board: Board?) {
    self.groups = BoardTicketGroups(tickets)
    self.board = board
  }

  var body: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.lg) {
      groupSection("Started", id: "started", rows: groups.started, chip: ("Started", .active))
      groupSection("Ready", id: "ready", rows: groups.ready, chip: ("Ready", .success))
      groupSection("Waiting on dependencies", id: "blocked", rows: groups.blocked, chip: ("Blocked", .attention))
    }
  }

  @ViewBuilder
  private func groupSection(
    _ title: String, id: String, rows: [TicketQueue.Ticket], chip: (String, FactoryTone)
  ) -> some View {
    if !rows.isEmpty {
      let isOpen = expanded.contains(id)
      let shown = isOpen ? rows : Array(rows.prefix(Self.cap))
      SectionHeading(title: "\(title) · \(rows.count)")
      ForEach(shown) { ticket in
        ticketRow(ticket, defaultChip: chip)
      }
      if rows.count > Self.cap {
        Button(isOpen ? "Show fewer" : "Show all \(rows.count)") {
          if isOpen { expanded.remove(id) } else { expanded.insert(id) }
        }
        .buttonStyle(PhoneButtonStyle(.secondary))
      }
    }
  }

  private func ticketRow(_ ticket: TicketQueue.Ticket, defaultChip: (String, FactoryTone)) -> some View {
    let linkedItem = ticket.isStarted ? board?.items.first { $0.ticket == ticket.key } : nil
    let dep = BoardTicketGroups.dependencySentence(for: ticket)
    let chipTitle = linkedItem?.status.attention.word ?? defaultChip.0
    let chipTone = linkedItem?.status.attention.tone ?? (dep?.tone == .danger ? .danger : defaultChip.1)
    let stripe: FactoryTone? = (chipTone == .danger || chipTone == .attention) ? chipTone : nil
    let route: PhoneRoute = linkedItem.map { .item($0.id) } ?? .ticket(ticket)

    return NavigationLink(value: route) {
      FactoryCard(tone: stripe, padding: FactorySpacing.lg) {
        HStack(spacing: FactorySpacing.sm) {
          FactoryStateChip(chipTitle, tone: chipTone)
          if ticket.priority != .known(.none) {
            Text(verbatim: ticket.priority.word.capitalized)
              .factoryFont(.captionStrong)
              .foregroundStyle(theme.textSecondary)
          }
          Spacer(minLength: FactorySpacing.xs)
          Text(verbatim: ticket.key.rawValue)
            .factoryFont(.codeSmall)
            .foregroundStyle(theme.textSecondary)
        }
        Text(verbatim: ticket.title)
          .factoryFont(.bodyStrong)
          .foregroundStyle(theme.heading)
          .multilineTextAlignment(.leading)
          .fixedSize(horizontal: false, vertical: true)
        if let dep {
          Text(verbatim: dep.text)
            .factoryFont(.detail)
            .foregroundStyle(dep.tone == .neutral ? theme.text : theme.text(dep.tone))
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
        }
      }
    }
    .buttonStyle(.plain)
  }
}
