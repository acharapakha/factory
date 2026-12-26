import FactoryModel
import FactoryTheme
import SwiftUI

/// What the bar says about a request and what it lets the owner do.
struct Answer: Equatable {
  enum Offer: Hashable { case approve, reject, ask, giveUp, openAnew, goOn }
  let tone: FactoryTone
  let title: String
  let text: String
  var offers: Set<Offer> = []

  init(_ controller: ApprovalController) {
    switch controller.command.state {
    case .ready: self.init(standing: controller)
    case .sending:
      self.init(tone: .info, title: "Sending your answer", text: "Nothing is decided until the factory confirms it.")
    case .accepted:
      self.init(
        tone: .info, title: "The factory has your answer",
        text: "It has not carried it out yet. This page says so when it has.", offers: [.ask, .giveUp])
    case .answerUnknown:
      self.init(
        tone: .attention, title: "Unknown whether your answer arrived", text: "The factory is being asked about it.")
    case .unresolved(_, let why):
      self.init(
        tone: .attention, title: "Unknown whether your answer arrived", text: why.text, offers: [.ask, .giveUp])
    case .done(let command):
      if case .approve = command.action {
        self.init(
          tone: .success, title: "You approved this",
          text: "The factory goes on with the steps. The item shows whether the change was merged.")
      } else {
        self.init(tone: .success, title: "You rejected this", text: "The work on this item ends. Nothing is merged.")
      }
    case .refused(_, let refusal):
      self.init(tone: .danger, title: "Your answer was not carried out", text: refusal.text, offers: [.goOn])
    }
  }

  private init(standing controller: ApprovalController) {
    switch controller.standing {
    case .loading: self.init(tone: .info, title: "Asking the factory", text: "You can answer when the request is here.")
    case .failed(let problem): self.init(tone: .danger, title: "The request can't be read", text: problem.text)
    case .open where controller.canApprove:
      self.init(
        tone: .attention, title: "Your answer",
        text: "Approving and rejecting can't be taken back. Leaving it decides nothing.", offers: [.approve, .reject])
    case .open:
      self.init(
        tone: .attention, title: "You can only reject this or leave it",
        text: "Nobody approves a change that can't be shown. Rejecting can't be taken back.", offers: [.reject])
    case .notNow(.stale):
      self.init(
        tone: .attention, title: "No answer is possible now",
        text: "What is shown is old. You can answer when the factory has confirmed it.")
    case .notNow(.notDecidable):
      self.init(
        tone: .attention, title: "No answer is possible now",
        text: "The factory takes no decision on this at the moment.")
    case .notNow(.notFromHere):
      self.init(
        tone: .attention, title: "Decide this in the terminal", text: "This app can't send a decision yet.")
    case .changed:
      self.init(
        tone: .attention, title: "The request has changed",
        text: "It asks for something else than what you opened. Nothing was decided.", offers: [.openAnew])
    case .closedElsewhere:
      self.init(
        tone: .info, title: "This request is closed",
        text: "It needs no answer from you now. The item shows how it went on.")
    // The command says these two, and that is shown above.
    case .unsettled, .decided: self.init(tone: .success, title: "Decided", text: "")
    }
  }
  private init(tone: FactoryTone, title: String, text: String, offers: Set<Offer> = []) {
    (self.tone, self.title, self.text, self.offers) = (tone, title, text, offers)
  }
}

/// The only place to answer a request. When its words need more room than there is, they scroll and the buttons stay.
struct AnswerBar: View {
  enum Step: Hashable { case choosing, approving, rejecting }

  @Environment(\.factoryTheme) private var theme
  let desk: Desk
  let decision: Desk.Decision
  @State var step = Step.choosing
  @State private var isPreparing = false
  @State private var code = ""
  @State private var reason = ""
  @FocusState private var isWriting: Bool

  private var controller: ApprovalController { decision.controller }

  var body: some View {
    let answer = Answer(controller)
    VStack(alignment: .leading, spacing: FactorySpacing.md) {
      ViewThatFits(in: .vertical) {
        words(answer)
        ScrollView { words(answer) }
      }
      ViewThatFits(in: .horizontal) {
        HStack(spacing: FactorySpacing.md) { buttons(answer) }
        VStack(alignment: .leading, spacing: FactorySpacing.sm) { buttons(answer) }
      }
      .layoutPriority(1)
    }
    .padding(.horizontal, FactorySpacing.xl)
    .padding(.vertical, FactorySpacing.lg)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(theme.surface)
    .overlay(alignment: .top) { Rectangle().fill(theme.mark(answer.tone)).frame(height: 2) }
    // A confirmation is about what was on the screen. When that can't be decided any more, it starts anew.
    .onChange(of: answer) { step = .choosing }
  }

  @ViewBuilder private func words(_ answer: Answer) -> some View {
    VStack(alignment: .leading, spacing: FactorySpacing.sm) {
      switch step {
      case .choosing:
        heading(answer.title, answer.tone)
        Words(answer.text)
      case .approving:
        heading("Approve exactly this change?", .attention)
        Words(consequence)
        if isPreparing {
          Words("Asking the factory how to confirm it", .detail)
        } else if let problem = controller.questionProblem {
          Words("The factory can't be asked to confirm it. Nothing was sent. \(problem.text)", tone: .danger)
        } else if controller.question == .code {
          field("One-time code from your authenticator", $code)
        }
      case .rejecting:
        heading("Reject this change?", .danger)
        Words("This ends the work on the item, and nothing is merged. It can't be taken back.")
        field("Why (needed)", $reason)
      }
    }
  }
  private var consequence: String {
    let count = controller.card.state.value?.steps.count ?? 0
    let commit = controller.card.state.value?.commit.map { " for commit \($0.prefix(12))" } ?? ""
    return
      "The factory may then do the \(count) steps above\(commit), each at most once. It can't be taken back from here."
  }
  private func heading(_ text: String, _ tone: FactoryTone) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
      FactoryToneMark(tone: tone, size: 11)
      Text(text).factoryFont(.h4).foregroundStyle(theme.textStrong).accessibilityAddTraits(.isHeader)
    }
  }
  private func field(_ label: String, _ text: Binding<String>) -> some View {
    VStack(alignment: .leading, spacing: FactorySpacing.xs) {
      Text(label).factoryFont(.detailStrong).foregroundStyle(theme.text)
      TextField("", text: text, axis: .vertical)
        .accessibilityLabel(label)
        .textFieldStyle(.plain).factoryFont(.body).lineLimit(1...4)
        .padding(FactorySpacing.sm)
        .background(theme.background, in: .rect(cornerRadius: FactoryRadius.element))
        .overlay(RoundedRectangle(cornerRadius: FactoryRadius.element).strokeBorder(theme.borderControl))
        .focused($isWriting)
        .frame(maxWidth: 560)
        .onAppear { isWriting = true }
    }
  }

  @ViewBuilder private func buttons(_ answer: Answer) -> some View {
    switch step {
    case .choosing:
      if answer.offers.contains(.approve) {
        Button("Approve…", action: prepare).buttonStyle(DeskButton(isMain: true))
      }
      if answer.offers.contains(.reject) {
        Button("Reject…") { step = .rejecting }.buttonStyle(DeskButton(tone: .danger))
      }
      if answer.offers.contains(.ask) {
        Button("Ask again") { Task { await controller.command.ask() } }.buttonStyle(DeskButton())
      }
      if answer.offers.contains(.giveUp) {
        Button("Stop asking") { Task { await controller.command.giveUp() } }.buttonStyle(DeskButton())
      }
      if answer.offers.contains(.openAnew) {
        Button("Open what it asks now") { Task { await desk.openAnew(decision.summary.id) } }
          .buttonStyle(DeskButton(isMain: true))
      }
      if answer.offers.contains(.goOn) {
        Button("Back to the request") { controller.command.dismiss() }.buttonStyle(DeskButton(isMain: true))
      }
      Button(answer.offers.contains(.reject) ? "Leave it" : "Close", action: desk.leave).buttonStyle(DeskButton())
    case .approving:
      back
      if controller.questionProblem != nil, !isPreparing {
        Button("Ask again", action: prepare).buttonStyle(DeskButton())
      } else {
        let asksCode = controller.question == .code
        let typed = code.trimmingCharacters(in: .whitespacesAndNewlines)
        Button("Approve this change") {
          code = ""
          Task { await controller.approve(code: asksCode ? typed : nil) }
        }
        .buttonStyle(DeskButton(isMain: true))
        .disabled(isPreparing || controller.question == nil || (asksCode && typed.isEmpty))
      }
    case .rejecting:
      back
      let typed = reason.trimmingCharacters(in: .whitespacesAndNewlines)
      Button("Reject this change") { Task { await controller.reject(reason: typed) } }
        .buttonStyle(DeskButton(tone: .danger))
        .disabled(typed.isEmpty)
    }
  }
  private var back: some View {
    Button("Go back") { step = .choosing }.buttonStyle(DeskButton()).keyboardShortcut(.cancelAction)
  }

  private func prepare() {
    step = .approving
    isPreparing = true
    Task {
      await controller.prepare()
      isPreparing = false
    }
  }
}
