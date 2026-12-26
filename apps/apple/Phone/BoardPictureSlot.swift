import FactoryModel
import FactoryTheme
import SwiftUI

struct BoardTicketGroups {
  let started, ready, blocked: [TicketQueue.Ticket]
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
      case .known(.open), .known(.closed): return dep.key.rawValue
      case .known(.cancelled): tone = .danger; return "\(dep.key.rawValue) (cancelled)"
      case .known(.unknown): if tone != .danger { tone = .attention }; return "\(dep.key.rawValue) (state unknown)"
      case .other(let word): if tone != .danger { tone = .attention }; return "\(dep.key.rawValue) (\(word))"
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

  init(tickets: [TicketQueue.Ticket], board: Board?) { self.groups = BoardTicketGroups(tickets); self.board = board }

  var body: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.lg) {
      section("Started", id: "started", rows: groups.started, chip: ("Started", .active))
      section("Ready", id: "ready", rows: groups.ready, chip: ("Ready", .success))
      section("Waiting on dependencies", id: "blocked", rows: groups.blocked, chip: ("Blocked", .attention))
    }
  }

  @ViewBuilder
  private func section(_ title: String, id: String, rows: [TicketQueue.Ticket], chip: (String, FactoryTone)) -> some View {
    if !rows.isEmpty {
      let isOpen = expanded.contains(id)
      SectionHeading(title: "\(title) · \(rows.count)")
      ForEach(isOpen ? rows : Array(rows.prefix(Self.cap))) { ticket in
        let linked = ticket.isStarted ? board?.items.first { $0.ticket == ticket.key } : nil
        let dep = BoardTicketGroups.dependencySentence(for: ticket)
        let tone = linked?.status.attention.tone ?? (dep?.tone == .danger ? .danger : chip.1)
        let priority = ticket.priority == .known(.none) ? nil : ticket.priority.word.capitalized
        NavigationLink(value: linked.map { PhoneRoute.item($0.id) } ?? .ticket(ticket)) {
          FactoryCard(tone: (tone == .danger || tone == .attention) ? tone : nil, padding: FactorySpacing.lg) {
            CardHeader(chip: linked?.status.attention.word ?? chip.0, tone: tone, meta: priority, key: ticket.key.rawValue)
            Text(verbatim: ticket.title).factoryFont(.bodyStrong).foregroundStyle(theme.heading).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            if let dep {
              Text(verbatim: dep.text).factoryFont(.detail).foregroundStyle(dep.tone == .neutral ? theme.text : theme.text(dep.tone))
                .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
            }
          }
        }.buttonStyle(.plain)
      }
      if rows.count > Self.cap {
        Button(isOpen ? "Show fewer" : "Show all \(rows.count)") {
          if isOpen { expanded.remove(id) } else { expanded.insert(id) }
        }.buttonStyle(PhoneButtonStyle(.secondary))
      }
    }
  }
}
