import FactoryModel
import FactoryTheme
import SwiftUI

/// The desk keeps the facts. Only the text being entered belongs to this sheet.
struct ConfirmationSheet: View {
  @Environment(\.factoryTheme) private var theme
  let desk: FactoryDesk
  let id: Confirmation.ID
  @State private var words = ""

  static let cancelWarning =
    "Ending this work item stops its remaining work for good. It cannot undo commits, pull requests or merges that were already published."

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

  var body: some View {
    if let active = desk.confirmation, active.id == id {
      let action = button(active.what)
      PhoneSheet(title: action.title, onClose: desk.goBack) {
        facts(active)
        if desk.confirmationStatus == .checking { LoadingCard("Checking again…") }
        switch active.readiness {
        case .asking: LoadingCard("Checking how to confirm…")
        case .failed(let problem):
          FactoryBanner(tone: .danger, title: "Could not start confirmation", message: problem.textOnce)
        case .ready(let needsCode):
          if needsCode {
            PhoneField(label: "One-time authenticator code", prompt: "6-digit code", text: $words, isSecure: true)
          }
          Button(action.title) {
            Task { [words] in await desk.carryOut(id, words) }
          }.buttonStyle(PhoneButtonStyle(action.style)).disabled(!active.isComplete(words) || !desk.isConfirmationValid)
        }
      }
    } else {
      // The presentation is still on screen during dismissal, after its facts are gone.
      theme.background.ignoresSafeArea()
    }
  }

  @ViewBuilder private func facts(_ active: Confirmation) -> some View {
    switch active.facts {
    case .sent(let command):
      Text(verbatim: command.action.text).factoryFont(.h2)
      FactoryBanner(tone: .attention, title: "The factory may have acted already",
        message: "This device will forget the request. Check what happened before trying again.")
    case .ticket(let ticket):
      Text(verbatim: ticket.title).factoryFont(.h2)
      FactoryKeyValueRow("Ticket", value: ticket.key.rawValue, monospacedValue: true)
      if let project = desk.board.state.value?.project { FactoryKeyValueRow("Project", value: project) }
      Text("The factory accepts this ticket and begins work as soon as a run slot is free.").factoryFont(.body)
    case .item(let item):
      Text(verbatim: item.ticket.rawValue).factoryFont(.h2)
      if let title = item.title { Text(verbatim: title).factoryFont(.bodyStrong) }
      if active.what == .command(.cancel) {
        FactoryBanner(tone: .danger, title: "Cannot be undone", message: Self.cancelWarning)
        PhoneField(label: "Reason (optional)", prompt: "Why end this item?", text: $words)
      } else {
        Text("If the agent had not finished this step, it starts again from the beginning and its work so far is lost.").factoryFont(.body)
      }
    case .request(let digest, let lines):
      Text(verbatim: desk.title(of: active.subject)).factoryFont(.h2)
      FactoryKeyValueRow("Request digest", value: digest.rawValue, monospacedValue: true)
      if active.what == .command(.reject) {
        FactoryBanner(tone: .danger, title: "Cannot be undone", message: ApprovalPresentation.rejectConsequence)
      } else if active.what == .command(.withdraw) {
        FactoryBanner(tone: .attention, title: "Only before shipping begins", message: ApprovalPresentation.withdrawConsequence)
      } else {
        FactoryBanner(tone: .danger, title: "Confirm the exact request", message: "Pushing and merging cannot be undone automatically.")
      }
      ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
        if line.isWarning {
          FactoryBanner(tone: .attention, title: "Warning", message: line.text)
        } else {
          Text(verbatim: line.text).factoryFont(.body).fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("confirmation-line")
        }
      }
      if active.what == .command(.reject) {
        PhoneField(label: "Reason (required)", prompt: "Why reject this change?", text: $words)
      }
    }
  }
}
