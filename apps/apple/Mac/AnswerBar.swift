import FactoryBoard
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
  /// Why the message is still there after an OK.
  private(set) var stuck: String?

  static let checking = Answer(tone: .attention, title: "Checking again…", text: "")

  init(_ controller: ApprovalController) {
    self = Answer(sent: controller.command, of: controller.digest) ?? Answer(standing: controller)
    if controller.canWithdraw { offers.insert(.command(.withdraw)) }
  }

  /// Nil when nothing was sent and nothing can be. `isListed` says that the factory would take something.
  init?(_ command: CommandController, offers: Set<FactoryCommand.Kind>, isListed: Bool) {
    if let sent = Answer(sent: command) {
      self = sent
    } else if !offers.isEmpty {
      self.init(
        tone: .info, title: "What you can do", text: "Nothing is sent before you have confirmed it.",
        offers: Set(offers.map(Offer.command)))
    } else if isListed {
      self.init(tone: .info, title: "Do this in the terminal", text: "This app can't send it to this factory.")
    } else {
      return nil
    }
  }

  /// What became of a command, or nil when none is on its way.
  private init?(sent controller: CommandController, of digest: Digest? = nil) {
    if controller.state == .ready, let problem = controller.problem {
      self.init(
        tone: .attention, title: "Unknown whether you have sent something already", text: problem.text, offers: [.ask])
      return
    }
    let isDecision = if case .approval = controller.state.command?.action.subject { true } else { false }
    let it = isDecision ? "answer" : "request"
    let before =
      digest != nil && controller.state.command?.action.digest != digest ? "It was about what this asked before. " : ""
    switch controller.state {
    case .ready: return nil
    case .sending:
      self.init(tone: .info, title: "Sending your \(it)", text: "Nothing is certain until the factory confirms it.")
    case .accepted(_, let unresolved):
      self.init(
        tone: unresolved == nil ? .info : .attention, title: "The factory has your \(it)",
        text: before
          + (unresolved?.textAfterAcceptance ?? "It has not carried it out yet. This page says so when it has."),
        offers: [.ask, .giveUp])
    case .answerUnknown:
      self.init(tone: .attention, title: "Unknown whether your \(it) arrived", text: "The factory is being asked.")
    case .unresolved(_, let why):
      self.init(
        tone: .attention, title: "Unknown whether your \(it) arrived", text: before + why.text,
        offers: [.ask, .giveUp])
    case .done(let command):
      let (title, text) = Self.end(of: command.action.kind)
      let back =
        command.action.kind == .approve && controller.offers(.withdraw)
        ? " After your OK it can be taken back, as long as nothing was done under it." : ""
      self.init(tone: .success, title: title, text: before + text + back, offers: [.understood])
    case .refused(_, let refusal):
      self.init(
        tone: .danger, title: "Your \(it) was not carried out", text: before + refusal.text,
        offers: [.understood])
    }
    if controller.isStuck { stuck = CommandController.stuckText }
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
        text: controller.incompleteChange ?? "Nobody approves a change that can't be shown. A rejection is final.",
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
    case .closedElsewhere(let end):
      self.init(
        tone: .info, title: "This request is closed",
        text: "\(end.text) It needs no answer from you now. The item shows how it went on.")
    // The command says these two, and that is shown above.
    case .unsettled, .decided: self.init(tone: .success, title: "Decided", text: "")
    }
  }
  private init(tone: FactoryTone, title: String, text: String, offers: Set<Offer> = []) {
    (self.tone, self.title, self.text, self.offers) = (tone, title, text, offers)
  }
}

/// The only place to send something from. When its words need more room than there is, they scroll and the buttons stay.
struct AnswerBar: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  let desk: Desk
  let place: Desk.Place
  let answer: Answer
  let command: CommandController
  @State private var words = ""
  /// Whether all that stands beside the last yes was on the screen. In a low window or large words it has to be scrolled.
  @State private var reading = FactoryReading()
  @FocusState private var isWriting: Bool

  private var confirming: Confirmation? {
    desk.core.confirmation?.subject == place ? desk.core.confirmation : nil
  }
  private var approves: Bool {
    confirming.map { $0.what == .command(.approve) } ?? answer.offers.contains(.command(.approve))
  }
  private func asking(_ what: Confirmation.What) -> Asking {
    switch what {
    case .command(let kind): Asking(kind, canTakeBack: command.offers(.withdraw))
    case .giveUp: Asking(givingUp: command.state.command?.action)
    }
  }

  private var isUnread: Bool { confirming?.isRead == false }
  /// In large words all that is not needed for reading would leave no room to read. It comes when all was read.
  private var onlyReads: Bool { isUnread && dynamicTypeSize.isAccessibilitySize }

  var body: some View {
    ScrollViewReader { bar(scroll: $0) }
      .onChange(of: reading.isWhole, initial: true) {
        if reading.isWhole, let confirming { desk.core.hasShownAll(confirming.id) }
      }
  }
  private func bar(scroll: ScrollViewProxy) -> some View {
    VStack(alignment: .leading, spacing: FactorySpacing.md) {
      ViewThatFits(in: .vertical) {
        said
        ScrollView { said }
      }
      // A text that comes late would be measured once without its scroll view, and so pass for read as a whole.
      .id(confirming?.text)
      // Never in the part that scrolls: in large words nobody would find it there.
      if confirming != nil && desk.core.confirmationStatus == .checking {
        Words(desk.whyChecking(), .detail, tone: .attention)
      }
      if isUnread && !onlyReads && confirming?.readiness != .asking { Words(FactoryModel.Confirmation.unreadText, .detail, tone: .attention) }
      if approves && !onlyReads && desk.hasUnreadChange(place) {
        Words("You have not opened the change yet.", .detail, tone: .attention)
      }
      input.layoutPriority(1)
      ViewThatFits(in: .horizontal) {
        HStack(spacing: FactorySpacing.md) { buttons(scroll) }
        VStack(alignment: .leading, spacing: FactorySpacing.sm) { buttons(scroll) }
      }
      .layoutPriority(1)
    }
    .padding(.horizontal, FactorySpacing.xl)
    .padding(.vertical, FactorySpacing.lg)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(theme.surface)
    .overlay(alignment: .top) { Rectangle().fill(theme.mark(answer.tone)).frame(height: 2) }
  }

  @ViewBuilder private var said: some View {
    VStack(alignment: .leading, spacing: FactorySpacing.sm) {
      if let confirming {
        let text = asking(confirming.what)
        heading(text.title, text.tone ?? .attention)
        if confirming.what == .command(.approve), case .request(_, let lines) = confirming.facts {
          VStack(alignment: .leading, spacing: FactorySpacing.xs) {
            ForEach(Array(lines.enumerated()), id: \.offset) {
              Words($1.text, .detail, tone: $1.isWarning ? .danger : nil)
            }
            Words(text.consequence)
          }
          .factoryRead(reading)
        } else if confirming.what == .command(.start), let ticket = confirming.text {
          VStack(alignment: .leading, spacing: FactorySpacing.md) {
            TicketTextView(ticket, changes: confirming.changes)
            Words(text.consequence)
          }
          .factoryRead(reading)
        } else {
          Words(text.consequence)
        }
      } else {
        heading(answer.title, answer.tone)
        Words(answer.text)
        if answer.offers.contains(.understood) {
          Words("OK puts this message away. Close leaves the page, and the message stays at the side.", .detail)
        }
        if let stuck = answer.stuck { Words(stuck, tone: .attention) }
      }
    }
  }
  @ViewBuilder private var input: some View {
    switch confirming?.what {
    case .command(.approve):
      switch confirming?.readiness {
      case .asking: Words("Asking the factory how to confirm it", .detail)
      case .failed(let problem):
        Words("The factory can't be asked to confirm it. Nothing was sent. \(problem.textOnce)", tone: .danger)
      case .ready(needsCode: true) where isUnread: EmptyView()
      case .ready(needsCode: true): field("One-time code from your authenticator") { SecureField("", text: $words) }
      case .ready, nil: EmptyView()
      }
    case .command(.reject): field("Why (needed)") { reason }
    case .command(.cancel): field("Why (if you want to say it)") { reason }
    case .command(.start):
      switch confirming?.readiness {
      case .asking: Words("Asking the tracker what the ticket says now", .detail)
      case .failed(let problem):
        Words("The text of the ticket can't be read, so it can't be started. \(problem.textOnce)", tone: .danger)
      case .ready, nil: EmptyView()
      }
    case .command(.withdraw), .command(.resume), .giveUp, nil: EmptyView()
    }
  }
  private var reason: some View { TextField("", text: $words, axis: .vertical).lineLimit(1...4) }
  private func heading(_ text: String, _ tone: FactoryTone) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: FactorySpacing.sm) {
      FactoryToneMark(tone: tone, size: 11)
      Text(text).factoryFont(.h4).foregroundStyle(theme.textStrong).accessibilityAddTraits(.isHeader)
    }
  }
  private func field(_ label: String, @ViewBuilder _ input: () -> some View) -> some View {
    VStack(alignment: .leading, spacing: FactorySpacing.xs) {
      Text(label).factoryFont(.detailStrong).foregroundStyle(theme.text)
      input()
        .accessibilityLabel(label)
        .textFieldStyle(.plain).factoryFont(.body)
        .padding(FactorySpacing.sm)
        .background(theme.background, in: .rect(cornerRadius: FactoryRadius.element))
        .overlay(RoundedRectangle(cornerRadius: FactoryRadius.element).strokeBorder(theme.borderControl))
        .focused($isWriting)
        .frame(maxWidth: 560)
        .onAppear { isWriting = true }
    }
  }

  @ViewBuilder private func buttons(_ scroll: ScrollViewProxy) -> some View {
    if let confirming {
      Button("Go back", action: desk.core.goBack).buttonStyle(DeskButton()).keyboardShortcut(.cancelAction)
      if case .failed = confirming.readiness {
        Button("Ask again") { desk.core.confirm(confirming.what, about: place) }.buttonStyle(DeskButton())
          .disabled(!desk.core.isConfirmationValid)
      } else {
        let text = asking(confirming.what)
        let typed = words
        if isUnread { DeskAction("Read on", key: .downArrow, .command, isMain: true) { reading.readOn(scroll) } }
        if !onlyReads {
          // It takes two keys, so that a key pressed twice confirms nothing.
          DeskAction(text.confirm, key: .return, .command, tone: text.tone, isMain: text.tone == nil) {
            Task { await desk.core.carryOut(confirming.id, typed) }
          }
          .disabled(!confirming.isComplete(typed) || !desk.core.isConfirmationValid)
        }
      }
    } else {
      ForEach(FactoryCommand.Kind.allCases.filter { answer.offers.contains(.command($0)) }, id: \.self) { kind in
        ask(.command(kind), isMain: [.approve, .start, .resume].contains(kind))
      }
      if answer.offers.contains(.ask) {
        DeskAction("Ask again", key: "r") { Task { await command.ask() } }
      }
      if answer.offers.contains(.giveUp) { ask(.giveUp) }
      if answer.offers.contains(.openAnew), case .approval(let id) = place, let approval = desk.core.approval(id) {
        DeskAction("Open what it asks now", key: "o", isMain: true) { Task { await desk.openAnew(approval) } }
      }
      if answer.offers.contains(.understood) {
        DeskAction("OK", key: .return, [], isMain: true) { Task { await command.dismiss() } }
      }
      Button(answer.offers.contains(.command(.reject)) ? "Leave it" : "Close", action: desk.leave)
        .buttonStyle(DeskButton()).keyboardShortcut(.cancelAction)
    }
  }
  private func ask(_ what: Confirmation.What, isMain: Bool = false) -> some View {
    let text = asking(what)
    return DeskAction(text.button, key: text.key, tone: what == .giveUp ? nil : text.tone, isMain: isMain) {
      desk.core.confirm(what, about: place)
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
          + (key == .return ? "↩" : key == .downArrow ? "↓" : String(key.character).uppercased()))
  }
}
