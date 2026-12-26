import FactoryModel
import FactoryTheme
import SwiftUI

/// What the bar says about a request, an item or a ticket, and what it lets the owner do.
struct Answer: Equatable {
  enum Offer: Hashable {
    case command(FactoryCommand.Kind)
    case ask, giveUp, openAnew, understood
  }
  let tone: FactoryTone
  let title: String
  let text: String
  private(set) var offers: Set<Offer> = []

  init(_ controller: ApprovalController) {
    self = Answer(sent: controller.command) ?? Answer(standing: controller)
    if controller.canWithdraw { offers.insert(.command(.withdraw)) }
  }

  /// Nil when nothing was sent and nothing can be. `can` is what the factory lists.
  init?(_ command: CommandController, can: Set<FactoryCommand.Kind>) {
    if let sent = Answer(sent: command) {
      self = sent
      return
    }
    let offered = can.filter(command.offers)
    if can.isEmpty { return nil }
    if offered.isEmpty {
      self.init(tone: .info, title: "Do this in the terminal", text: "This app can't send it to this factory.")
    } else {
      self.init(
        tone: .info, title: "What you can do", text: "Nothing is sent before you have confirmed it.",
        offers: Set(offered.map(Offer.command)))
    }
  }

  /// What became of a command, or nil when none is on its way.
  private init?(sent controller: CommandController) {
    if controller.state == .ready, let problem = controller.problem {
      self.init(
        tone: .attention, title: "Unknown whether you have sent something already", text: problem.text, offers: [.ask])
      return
    }
    let isDecision = if case .approval = controller.state.command?.action.subject { true } else { false }
    let it = isDecision ? "answer" : "request"
    switch controller.state {
    case .ready: return nil
    case .sending:
      self.init(tone: .info, title: "Sending your \(it)", text: "Nothing is certain until the factory confirms it.")
    case .accepted:
      self.init(
        tone: .info, title: "The factory has your \(it)",
        text: "It has not carried it out yet. This page says so when it has.", offers: [.ask, .giveUp])
    case .answerUnknown:
      self.init(tone: .attention, title: "Unknown whether your \(it) arrived", text: "The factory is being asked.")
    case .unresolved(_, let why):
      self.init(
        tone: .attention, title: "Unknown whether your \(it) arrived", text: why.text, offers: [.ask, .giveUp])
    case .done(let command):
      let (title, text) = Self.end(of: command.action.kind)
      self.init(tone: .success, title: title, text: text, offers: [.understood])
    case .refused(_, let refusal):
      self.init(tone: .danger, title: "Your \(it) was not carried out", text: refusal.text, offers: [.understood])
    }
  }
  private static func end(of kind: FactoryCommand.Kind) -> (String, String) {
    switch kind {
    case .approve:
      ("You approved this", "The factory goes on with the steps. The item shows whether the change was merged.")
    case .reject: ("You rejected this", "The work on this item ends. Nothing is merged.")
    case .withdraw:
      ("You took the approval back", "It no longer holds. When the factory asks anew, that stands at the side.")
    case .start: ("The factory has taken this ticket", "Its item on the board shows how the work goes.")
    case .resume: ("The factory lets the work go on", "This page shows what happens now.")
    case .cancel: ("The factory ends this item", "What still runs is stopped first. This page shows when it has ended.")
    }
  }

  private init(standing controller: ApprovalController) {
    let isFinal =
      controller.command.offers(.withdraw)
      ? "An approval can be taken back only as long as nothing was done under it. A rejection is final."
      : "Approving and rejecting can't be taken back."
    switch controller.standing {
    case .loading: self.init(tone: .info, title: "Asking the factory", text: "You can answer when the request is here.")
    case .failed(let problem): self.init(tone: .danger, title: "The request can't be read", text: problem.text)
    case .open where controller.canApprove:
      self.init(
        tone: .attention, title: "Your answer", text: "\(isFinal) Leaving it decides nothing.",
        offers: controller.canReject ? [.command(.approve), .command(.reject)] : [.command(.approve)])
    case .open where controller.command.offers(.approve):
      self.init(
        tone: .attention, title: "You can only reject this or leave it",
        text: "Nobody approves a change that can't be shown. A rejection is final.",
        offers: controller.canReject ? [.command(.reject)] : [])
    case .open:
      self.init(
        tone: .attention, title: "You can only reject this here",
        text: "Approve it in the terminal. A rejection is final.", offers: [.command(.reject)])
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
        tone: .attention, title: "Decide this in the terminal", text: "This app can't send a decision to this factory.")
    case .changed:
      self.init(
        tone: .attention, title: "The request has changed",
        text: "It asks for something else than what you opened. Nothing was decided.", offers: [.openAnew])
    case .closedElsewhere where controller.canWithdraw:
      self.init(
        tone: .success, title: "This is approved", text: "Nothing was done under it yet, so it can be taken back.")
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

/// The words around one command: on its button, on its confirmation and what can't be undone.
private struct Asking {
  let button: String
  let key: KeyEquivalent
  let title: String
  let consequence: String
  let confirm: String
  var tone: FactoryTone?

  init(_ kind: FactoryCommand.Kind, _ controller: ApprovalController?) {
    switch kind {
    case .approve:
      let card = controller?.card.state.value
      let commit = card?.commit.map { " for commit \($0.prefix(12))" } ?? ""
      let back =
        controller?.command.offers(.withdraw) == true
        ? "It can be taken back only as long as nothing was done under it." : "It can't be taken back from here."
      (button, key, confirm) = ("Approve…", "a", "Approve this change")
      title = "Approve exactly this change?"
      consequence =
        "The factory may then do the \(card?.steps.count ?? 0) steps above\(commit), each at most once. \(back)"
    case .reject:
      (button, key, confirm, tone) = ("Reject…", "j", "Reject this change", .danger)
      title = "Reject this change?"
      consequence = "This ends the work on the item, and nothing is merged. It can't be taken back."
    case .withdraw:
      (button, key, confirm) = ("Take it back…", "b", "Take the approval back")
      title = "Take the approval back?"
      consequence = "This works only as long as nothing was done under it. The work then waits for a new decision."
    case .start:
      (button, key, confirm) = ("Start…", "s", "Start this ticket")
      title = "Start this ticket?"
      consequence =
        "The factory makes an item of it, and agents begin to work. You can end the item later, but not get back what they have used."
    case .resume:
      (button, key, confirm) = ("Let it go on…", "g", "Let it go on")
      title = "Let the stopped work go on?"
      consequence =
        "If the agent hadn't finished this step, it starts the step again and its work so far is lost. That can't be taken back."
    case .cancel:
      (button, key, confirm, tone) = ("End it…", "e", "End this item", .danger)
      title = "End this item?"
      consequence =
        "The factory stops the work on it for good. It can't be taken back. What was merged already stays merged."
    }
  }
}

/// The only place to send something from. When its words need more room than there is, they scroll and the buttons stay.
struct AnswerBar: View {
  @Environment(\.factoryTheme) private var theme
  let desk: Desk
  let place: Desk.Place
  let answer: Answer
  let command: CommandController
  /// The command that is being confirmed, or nil while the owner chooses.
  @State var asking: FactoryCommand.Kind?
  @State private var isPreparing = false
  @State private var cannotForget = false
  @State private var words = ""
  @FocusState private var isWriting: Bool

  private var approval: ApprovalController? {
    if case .approval(let id) = place { desk.decision(id)?.controller } else { nil }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.md) {
      ViewThatFits(in: .vertical) {
        said
        ScrollView { said }
      }
      ViewThatFits(in: .horizontal) {
        HStack(spacing: FactorySpacing.md) { buttons }
        VStack(alignment: .leading, spacing: FactorySpacing.sm) { buttons }
      }
      .layoutPriority(1)
    }
    .padding(.horizontal, FactorySpacing.xl)
    .padding(.vertical, FactorySpacing.lg)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(theme.surface)
    .overlay(alignment: .top) { Rectangle().fill(theme.mark(answer.tone)).frame(height: 2) }
    // A confirmation is about what was on the screen. When that can't be decided any more, it starts anew.
    .onChange(of: answer) {
      ask(nil)
      cannotForget = false
    }
  }

  @ViewBuilder private var said: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.sm) {
      if let asking {
        let text = Asking(asking, approval)
        heading(text.title, text.tone ?? .attention)
        Words(text.consequence)
        switch asking {
        case .approve:
          if isPreparing {
            Words("Asking the factory how to confirm it", .detail)
          } else if let problem = approval?.questionProblem {
            Words("The factory can't be asked to confirm it. Nothing was sent. \(problem.text)", tone: .danger)
          } else if approval?.question == .code {
            field("One-time code from your authenticator")
          }
        case .reject: field("Why (needed)")
        case .cancel: field("Why (if you want to say it)")
        case .withdraw, .start, .resume: EmptyView()
        }
      } else {
        heading(answer.title, answer.tone)
        Words(answer.text)
        if cannotForget {
          Words("This device can't stop asking now. Unlock it and try again.", tone: .danger)
        }
      }
    }
  }
  private func heading(_ text: String, _ tone: FactoryTone) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
      FactoryToneMark(tone: tone, size: 11)
      Text(text).factoryFont(.h4).foregroundStyle(theme.textStrong).accessibilityAddTraits(.isHeader)
    }
  }
  private func field(_ label: String) -> some View {
    VStack(alignment: .leading, spacing: FactorySpacing.xs) {
      Text(label).factoryFont(.detailStrong).foregroundStyle(theme.text)
      TextField("", text: $words, axis: .vertical)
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

  @ViewBuilder private var buttons: some View {
    if let asking {
      Button("Go back") { ask(nil) }.buttonStyle(DeskButton()).keyboardShortcut(.cancelAction)
      if asking == .approve, approval?.questionProblem != nil, !isPreparing {
        Button("Ask again") { ask(.approve) }.buttonStyle(DeskButton())
      } else {
        let text = Asking(asking, approval)
        let typed = words.trimmingCharacters(in: .whitespacesAndNewlines)
        // It takes two keys, so that a key pressed twice confirms nothing.
        DeskAction(text.confirm, key: .return, .command, tone: text.tone, isMain: text.tone == nil) {
          words = ""
          Task { await desk.send(asking, about: place, typed) }
        }
        .disabled(!isComplete(asking, typed))
      }
    } else {
      ForEach(FactoryCommand.Kind.allCases.filter { answer.offers.contains(.command($0)) }, id: \.self) { kind in
        let text = Asking(kind, approval)
        DeskAction(text.button, key: text.key, tone: text.tone, isMain: [.approve, .start, .resume].contains(kind)) {
          ask(kind)
        }
      }
      if answer.offers.contains(.ask) {
        DeskAction("Ask again", key: "r") { Task { await command.ask() } }
      }
      if answer.offers.contains(.giveUp) {
        DeskAction("Stop asking", key: "k") { Task { cannotForget = await !command.giveUp() } }
      }
      if answer.offers.contains(.openAnew), case .approval(let id) = place {
        DeskAction("Open what it asks now", key: "o", isMain: true) { Task { await desk.openAnew(id) } }
      }
      if answer.offers.contains(.understood) {
        DeskAction("OK", key: .return, [], isMain: true) { command.dismiss() }
      }
      Button(answer.offers.contains(.command(.reject)) ? "Leave it" : "Close", action: desk.leave)
        .buttonStyle(DeskButton()).keyboardShortcut(.cancelAction)
    }
  }
  private func isComplete(_ kind: FactoryCommand.Kind, _ typed: String) -> Bool {
    switch kind {
    case .approve: !isPreparing && approval?.question != nil && (approval?.question == .yes || !typed.isEmpty)
    case .reject: !typed.isEmpty
    case .withdraw, .start, .resume, .cancel: true
    }
  }

  private func ask(_ kind: FactoryCommand.Kind?) {
    asking = kind
    words = ""
    guard kind == .approve, let approval else { return }
    isPreparing = true
    Task {
      await approval.prepare()
      isPreparing = false
    }
  }
}

/// A button with a key of its own, because the Mac's Tab key goes to buttons only when its owner has set that.
private struct DeskAction: View {
  let title: String
  let key: KeyEquivalent
  let modifiers: EventModifiers
  let tone: FactoryTone?
  let isMain: Bool
  let action: () -> Void

  init(
    _ title: String, key: KeyEquivalent, _ modifiers: EventModifiers = [.command, .shift], tone: FactoryTone? = nil,
    isMain: Bool = false, action: @escaping () -> Void
  ) {
    (self.title, self.key, self.modifiers, self.tone, self.isMain, self.action) =
      (title, key, modifiers, tone, isMain, action)
  }
  var body: some View {
    Button(title, action: action)
      .buttonStyle(DeskButton(tone: tone, isMain: isMain))
      .keyboardShortcut(key, modifiers: modifiers)
      .help(
        (modifiers.contains(.shift) ? "⇧" : "") + (modifiers.contains(.command) ? "⌘" : "")
          + (key == .return ? "↩" : String(key.character).uppercased()))
  }
}
