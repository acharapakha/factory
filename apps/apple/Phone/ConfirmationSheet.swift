import FactoryBoard
import FactoryModel
import FactoryTheme
import SwiftUI

/// The desk keeps the facts. Only the text being entered belongs to this sheet.
struct ConfirmationSheet: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let desk: FactoryDesk
  let id: Confirmation.ID
  @State private var words = ""
  /// The button stands beside the facts and not below them, so somebody could approve without having seen the end.
  @State private var reading = FactoryReading()
  @State private var goesToCode = false
  /// It stays true: the bar can grow when its button changes, and would else go back and forth.
  @State private var wasCodeInSight = false

  static let cancelWarning =
    "Ending this work item stops its remaining work for good. It cannot undo commits, pull requests or merges that were already published."
  static let codeLength = 6
  /// What of the entered text can be a code. A tap too many adds nothing, and a pasted code may have a gap.
  static func code(_ typed: String) -> String { String(typed.filter { $0.isASCII && $0.isNumber }.prefix(codeLength)) }

  private func button(_ what: Confirmation.What) -> (title: String, style: PhoneButtonStyle.Kind) {
    switch what {
    case .command(.approve): ("Confirm approval", .primary)
    case .command(.reject): ("Reject and end item", .danger)
    case .command(.withdraw): ("Take back approval", .danger)
    case .command(.start): ("Start ticket", .primary)
    case .command(.cancel): ("End item", .danger)
    case .command(.resume): ("Let stopped run go on", .primary)
    case .giveUp: ("Stop asking", .danger)
    }
  }
  private func isReady(_ active: Confirmation) -> Bool {
    active.isComplete(words) && desk.isConfirmationValid
      && (active.readiness != .ready(needsCode: true) || words.count == Self.codeLength)
  }

  var body: some View {
    if let active = desk.confirmation, active.id == id {
      let action = button(active.what)
      PhoneSheet(title: action.title, onClose: desk.goBack) {
        facts(active)
      } bar: { scroll in
        let status = status(active)
        PhoneDock(note: status?.text, tone: status?.tone ?? .neutral, isBusy: status?.isBusy ?? false) {
          if isChecking {
            Button("Check now") { Task { await checkNow(active) } }.buttonStyle(PhoneButtonStyle(.secondary)).disabled(isAsking(active))
          } else if case .ready = active.readiness {
            if !active.isRead {
              Button("Read on") { withAnimation { reading.readOn(scroll) } }.buttonStyle(PhoneButtonStyle(.primary))
            }
            // The field comes below all that was read, so under this bar. The page never goes there by itself: a short
            // request is read as soon as it is there, and its title would be gone before anybody has seen it.
            if asksForCode(active), words.isEmpty, !goesToCode, !wasCodeInSight {
              Button("Go to the code") { goesToCode = true }.buttonStyle(PhoneButtonStyle(.primary))
            } else
            // In the largest text both would leave no room to read.
            if active.isRead || !dynamicTypeSize.isAccessibilitySize {
              Button(action.title) {
                Task { [words] in await desk.carryOut(id, words) }
              }.buttonStyle(PhoneButtonStyle(action.style)).disabled(!isReady(active))
            }
          } else if case .failed = active.readiness, active.what == .command(.start) {
            Button("Ask again") { desk.confirm(active.what, about: active.subject) }.buttonStyle(PhoneButtonStyle(.secondary))
          }
        }
        // Only now the bar has its last height.
        .onChange(of: goesToCode) { withAnimation { scroll.scrollTo(PhoneField.place, anchor: .bottom) } }
      }
      .onChange(of: reading.isWhole, initial: true) { if reading.isWhole { desk.hasShownAll(id) } }
      .onChange(of: words) { if active.readiness == .ready(needsCode: true) { words = Self.code(words) } }
    } else {
      // The presentation is still on screen during dismissal, after its facts are gone.
      theme.background.ignoresSafeArea()
    }
  }

  /// The keyboard would cover what has to be read first.
  private func asksForCode(_ active: Confirmation) -> Bool { active.isRead && active.readiness == .ready(needsCode: true) }
  private var isChecking: Bool { desk.confirmationStatus == .checking }
  private func isAsking(_ active: Confirmation) -> Bool {
    if case .approval(let id) = active.subject, desk.approval(id)?.card.isAsking == true { return true }
    if case .ticket = active.subject, desk.queue.isAsking { return true }
    return desk.board.isAsking
  }
  private func checkNow(_ active: Confirmation) async {
    async let board: Void = desk.refresh()
    if case .approval(let id) = active.subject { await desk.approval(id)?.card.refresh() }
    if case .ticket = active.subject { await desk.queue.refresh() }
    await board
  }

  /// Why the button is not there or does nothing.
  private func status(_ active: Confirmation) -> (text: String, tone: FactoryTone, isBusy: Bool)? {
    if case .failed(let problem) = active.readiness {
      if active.what == .command(.start) {
        return ("The text of the ticket can't be read, so it can't be started. \(problem.textOnce)", .danger, false)
      }
      return ("The factory can't be asked how to confirm this. Nothing was sent. \(problem.textOnce)", .danger, false)
    }
    if let problem = desk.checkingProblem { return (problem, .attention, false) }
    if isChecking {
      return isAsking(active) ? ("Checking again…", .neutral, true) : ("This is old. Nothing was sent.", .attention, false)
    }
    if active.readiness == .asking {
      return (active.what == .command(.start) ? "Reading the ticket…" : "Checking how to confirm…", .neutral, true)
    }
    if !active.isRead { return (Confirmation.unreadText, .attention, false) }
    return nil
  }

  @ViewBuilder private func facts(_ active: Confirmation) -> some View {
    switch active.facts {
    case .sent(let command):
      heading(command.action.text)
      FactoryBanner(tone: .attention, title: "The factory may have acted already",
        message: "This device will forget the request. Check what happened before trying again.")
    case .ticket(let ticket):
      if active.text == nil { OutsideTitleView(ticket.outsideTitle, .h2, isHeading: true) }
      FactoryKeyValueRow("Ticket", value: ticket.key.rawValue, monospacedValue: true)
      if let project = desk.board.state.value?.project { FactoryKeyValueRow("Project", value: project) }
      if let text = active.text {
        VStack(alignment: .leading, spacing: FactorySpacing.lg) {
          TicketTextView(text, changes: active.changes)
          Text("The factory accepts this ticket and begins work as soon as a run slot is free.").factoryFont(.body)
            .fixedSize(horizontal: false, vertical: true)
        }
        .factoryRead(reading)
      }
    case .item(let item):
      heading(item.ticket.rawValue)
      if let title = item.outsideTitle { OutsideTitleView(title, .bodyStrong) }
      if active.what == .command(.cancel) {
        FactoryBanner(tone: .danger, title: "Cannot be undone", message: Self.cancelWarning)
        PhoneField(label: "Reason (optional)", prompt: "Why end this item?", text: $words)
      } else {
        Text("If the agent had not finished this step, it starts again from the beginning and its work so far is lost.").factoryFont(.body)
      }
    case .request(let digest, let lines):
      let title = OutsideTitleView(desk.outsideTitle(of: active.subject), .h2, isHeading: true, otherwise: desk.name(of: active.subject))
      if active.what != .command(.approve) { title }
      switch active.what {
      case .command(.reject):
        FactoryBanner(tone: .danger, title: "Cannot be undone", message: ApprovalPresentation.rejectConsequence)
        PhoneField(label: "Reason (required)", prompt: "Why reject this change?", text: $words)
      case .command(.withdraw):
        FactoryBanner(tone: .attention, title: "Only before shipping begins", message: ApprovalPresentation.withdrawConsequence)
      default:
        VStack(alignment: .leading, spacing: FactorySpacing.lg) {
          title
          approvalFacts(lines, canTakeBack: desk.command(active.subject)?.offers(.withdraw) ?? false)
        }
        .factoryRead(reading)
        if asksForCode(active) {
          PhoneField(label: "One-time authenticator code", prompt: "6-digit code", text: $words, isSecure: true) { wasCodeInSight = true }
        }
      }
      FactoryKeyValueRow("Request digest", value: digest.rawValue, monospacedValue: true)
    }
  }
  private func heading(_ text: String) -> some View {
    Text(verbatim: text).factoryFont(.h2).foregroundStyle(theme.heading).fixedSize(horizontal: false, vertical: true)
  }

  private func approvalFacts(_ lines: [ApprovalCard.Line], canTakeBack: Bool) -> some View {
    VStack(alignment: .leading, spacing: FactorySpacing.lg) {
      WarningsCard(lines: lines.filter(\.isWarning))
      ForEach(Array(lines.filter { !$0.isWarning }.enumerated()), id: \.offset) { _, line in
        Text(verbatim: line.text.withShortCommits).factoryFont(.body).fixedSize(horizontal: false, vertical: true)
          .accessibilityIdentifier("confirmation-line")
      }
      Text(ApprovalPresentation.approvalIsFinal(canTakeBack: canTakeBack)).factoryFont(.bodyStrong).foregroundStyle(theme.heading)
        .fixedSize(horizontal: false, vertical: true)
    }
  }
}

/// All that speaks against a request, in one place.
struct WarningsCard: View {
  @Environment(\.factoryTheme) private var theme
  let lines: [ApprovalCard.Line]

  var body: some View {
    if lines.contains(where: { !$0.text.isEmpty }) {
      FactoryCard(tone: .danger, padding: FactorySpacing.lg) {
        Text("Read this first").factoryFont(.h4).foregroundStyle(theme.text(.danger)).accessibilityAddTraits(.isHeader)
        ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
          Text(verbatim: line.text).factoryFont(.body).foregroundStyle(theme.textStrong).fixedSize(horizontal: false, vertical: true)
        }
      }
    }
  }
}

extension String {
  /// For the factory's own lines: twelve digits of a commit tell it apart, and forty break the sentence.
  var withShortCommits: String { replacing(/\b[0-9a-f]{40}\b/) { $0.output.prefix(12) } }
}
