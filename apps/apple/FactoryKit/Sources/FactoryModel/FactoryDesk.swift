import Foundation
import Observation

/// All that the owner does with one factory: what is opened, the one confirmation, and what became of each command. It
/// lives as long as its source, so nothing of that goes when a page does. Only a confirmation sends anything.
@MainActor @Observable
public final class FactoryDesk {
  public typealias Subject = FactoryCommand.Subject

  public let source: any FactorySource
  public let board: ScreenController<Board>
  public let queue: ScreenController<TicketQueue>
  /// At most one: a new one takes the place of the one before, and a late answer to that is void.
  public private(set) var confirmation: Confirmation?
  /// Why the last confirmation closed by itself or sent nothing.
  public private(set) var note: String?
  private var approvals: [ApprovalID: ApprovalController] = [:]
  /// Those about items and tickets.
  private var commands: [Subject: CommandController] = [:]
  /// A ticket that is started is no longer listed. Each is of the time before the next loss of access.
  private var tickets: [TicketKey: (ticket: TicketQueue.Ticket, losses: Int)] = [:]
  /// What the owner has read to its end, so that the next confirmation can say what is different.
  @ObservationIgnored private var readTexts: [TicketKey: TicketText] = [:]
  /// How many pages show it.
  @ObservationIgnored private var pages: [Subject: Int] = [:]
  /// The factory knows only the last question about a request, so the next one waits for the one before.
  @ObservationIgnored private(set) var questions: [ApprovalID: (id: UUID, task: Task<Void, Never>)] = [:]
  /// Only asked what holds up a start. It sends nothing.
  @ObservationIgnored private let looking: CommandController

  public init(_ source: any FactorySource) {
    self.source = source
    board = .board(source)
    queue = .queue(source)
    looking = CommandController(source)
    source.boardReads.follow(self)
  }
  /// This login may no longer read the project. What was about to be confirmed goes at once, before any view asks.
  func accessWasLost(_ problem: SourceProblem) {
    readTexts = [:]
    guard confirmation != nil else { return }
    goBack()
    note = "\(problem.textOnce) Nothing was sent."
  }

  /// Keeps the board up to date and asks about all that is outstanding, whatever page is open. The app starts it once.
  public func run() async {
    async let reading: Void = board.run()
    for await _ in source.changes() { await follow() }
    await reading
  }

  /// Asks again for the board, and for the queue when its refusal is what hides the board. For every "Try again".
  public func refresh() async {
    async let reading: Void = board.refresh()
    if source.boardReads.refusesQueue { await queue.refresh() }
    await reading
  }

  // MARK: Pages

  /// For a page that shows it, before it is shown. False for a request that is neither listed nor outstanding. A request that
  /// asks for something else by now is opened anew, once the end of what was sent about it has been read.
  @discardableResult
  public func open(_ subject: Subject) -> Bool {
    switch subject {
    case .approval(let id):
      let known = approvals[id]
      if let listed = board.state.value?.approvals.first(where: { $0.id == id }), known?.digest != listed.digest,
        known?.command.state ?? .ready == .ready
      {
        approvals[id] = ApprovalController(listed, board: board, source)
      }
      if approvals[id] == nil { return false }
    case .ticket, .item:
      if case .ticket(let key) = subject { tickets[key] = ticket(key).map { ($0, source.boardReads.losses) } }
      if commands[subject] == nil { commands[subject] = CommandController(source, about: subject) }
    }
    pages[subject, default: 0] += 1
    return true
  }
  /// For each `open`, when the page is gone for good. It takes back a confirmation, and nothing that was sent.
  public func close(_ subject: Subject) {
    if confirmation?.subject == subject { goBack() }
    if let count = pages[subject] { pages[subject] = count > 1 ? count - 1 : nil }
    tidy()
  }

  public func approval(_ id: ApprovalID) -> ApprovalController? { approvals[id] }
  /// Nil for what is neither opened nor outstanding.
  public func command(_ subject: Subject) -> CommandController? {
    if case .approval(let id) = subject { approvals[id]?.command } else { commands[subject] }
  }
  /// As listed, or as it was when it was opened. Nil once this login may not read the board or the queue: what it showed
  /// before is gone for good then.
  public func ticket(_ key: TicketKey) -> TicketQueue.Ticket? {
    listed(key) ?? tickets[key].flatMap { $0.losses == source.boardReads.losses ? $0.ticket : nil }
  }
  /// The only address of a ticket that a page may lead to.
  public func link(to ticket: TicketQueue.Ticket) -> URL? { Tracker.link(ticket.url, source: queue.state.value?.source) }
  /// Nil when nobody has given it one, or it is not known here.
  public func outsideTitle(of subject: Subject) -> OutsideTitle? {
    switch subject {
    case .approval(let id): approvals[id]?.outsideTitle
    case .item(let id): board.state.value?.item(id)?.outsideTitle
    case .ticket(let key): ticket(key)?.outsideTitle
    }
  }
  /// What a list calls it, on one line.
  public func name(of subject: Subject) -> String {
    outsideTitle(of: subject)?.line
      ?? {
        switch subject {
        case .approval(let id): "Request \(id)"
        case .item(let id): "Item \(id)"
        case .ticket(let key): "Ticket \(key)"
        }
      }()
  }
  private func listed(_ key: TicketKey) -> TicketQueue.Ticket? {
    queue.state.value?.answer?.tickets.first { $0.key == key }
  }

  /// What must not get lost: a command without an end that the owner has read, and an approval that can perhaps be taken
  /// back. An app shows a way to each of them, whatever page is open.
  public var outstanding: Set<Subject> {
    Set(approvals.filter { isOutstanding($1) }.map { .approval($0.key) })
      .union(commands.filter { $1.state != .ready }.keys)
  }
  private func isOutstanding(_ approval: ApprovalController) -> Bool {
    approval.command.state != .ready || approval.mayBeWithdrawn
  }
  /// Forgets what is closed and has nothing open: a change can be large.
  private func tidy() {
    for (id, approval) in approvals where pages[.approval(id)] == nil && !isOutstanding(approval) {
      approvals[id] = nil
    }
    for (subject, command) in commands where pages[subject] == nil && command.state == .ready {
      commands[subject] = nil
      if case .ticket(let key) = subject { tickets[key] = nil }
    }
  }
  func follow() async {
    for command in approvals.values.map(\.command) + commands.values where command.state.isUnsettled && !command.isFollowing {
      await command.ask()
    }
    // A card can hold a long change, so it is read again only for as long as it can say something new.
    for (id, approval) in approvals
    where pages[.approval(id)] == nil && approval.command.state == .ready && approval.mayBeWithdrawn {
      await approval.card.refresh()
    }
    tidy()
  }

  // MARK: What was sent before this start of the app

  /// Whether it says itself how this command ends.
  package func holds(_ id: FactoryCommand.ID) -> Bool {
    (approvals.values.map(\.command) + commands.values).contains { $0.state.command?.id == id }
  }
  /// Shows one from before as if it had been sent from here: the factory has it, or `why` nobody can say what became of
  /// it. Where another one about the same thing is still shown, that one comes first.
  package func takeUp(_ command: FactoryCommand, _ why: CommandState.Unresolved? = nil) {
    let subject = command.action.subject
    if case .approval(let id) = subject {
      if approvals[id] == nil, let digest = command.action.digest {
        let approval = ApprovalController(id, digest: digest, board: board, source)
        approvals[id] = approval
        Task { await approval.card.refresh() }
      }
    } else if commands[subject] == nil {
      commands[subject] = CommandController(source, about: subject)
    }
    self.command(subject)?.takeUp(command, why)
  }
  /// The owner has seen elsewhere how it ended. The factory no longer lists what is approved, so that is kept here.
  package func seen(_ command: FactoryCommand, _ answer: CommandAnswer) {
    if case .approve(let id, let digest, _) = command.action, answer == .done, approvals[id] == nil {
      let approval = ApprovalController(id, digest: digest, board: board, source)
      approvals[id] = approval
      Task { await approval.card.refresh() }
    }
    self.command(command.action.subject)?.seen(command, answer)
  }

  // MARK: Commands

  /// Why the work on a ticket can't be started now, or nil.
  public func startHold(of ticket: TicketKey) -> StartHold? { looking.startHold(of: ticket, board, queue) }

  /// What can be confirmed and sent about it now.
  public func offers(_ subject: Subject) -> Set<FactoryCommand.Kind> {
    if case .approval(let id) = subject {
      guard let approval = approvals[id] else { return [] }
      let all: [(FactoryCommand.Kind, Bool)] = [
        (.approve, approval.canApprove), (.reject, approval.canReject), (.withdraw, approval.canWithdraw),
      ]
      return Set(all.filter(\.1).map(\.0))
    }
    guard let command = commands[subject] else { return [] }
    let actions: [FactoryCommand.Action] =
      switch subject {
      case .item(let id):
        (board.state.value?.item(id)?.record.version).map {
          [.resume(id, seen: $0), .cancel(id, seen: $0, reason: nil)]
        } ?? []
      case .ticket(let key): [.start(key, seen: listed(key), revision: nil)]
      case .approval: []
      }
    return Set(actions.filter { command.offers($0, board, queue) }.map(\.kind))
  }

  /// Begins to ask for a yes, about what is shown now. Without an offer there is no confirmation.
  public func confirm(_ what: Confirmation.What, about subject: Subject) {
    goBack()
    guard let facts = facts(what, subject) else { return }
    let isApproval = what == .command(.approve)
    let asks = isApproval || what == .command(.start)
    let mine = Confirmation(
      what: what, subject: subject, facts: facts, readiness: asks ? .asking : .ready(needsCode: false), isRead: !asks)
    confirmation = mine
    if what == .command(.start), case .ticket(let key) = subject { Task { await read(key, for: mine.id) } }
    guard isApproval, case .approval(let id) = subject, case .request(let digest, _) = facts else { return }
    enqueue(id) { [self] in
      // Whoever has gone back meanwhile gets no question.
      guard confirmation?.id == mine.id else { return }
      let readiness: Confirmation.Readiness
      do throws(SourceProblem) {
        readiness = .ready(needsCode: try await source.question(for: id, digest: digest) == .code)
      } catch { readiness = .failed(error) }
      if confirmation?.id == mine.id { confirmation?.readiness = readiness }
    }
  }
  /// Nothing can be started before its text is here: the queue holds only the title.
  private func read(_ key: TicketKey, for id: Confirmation.ID) async {
    let answer: TicketAnswer
    do throws(SourceProblem) { answer = try await source.text(of: key) } catch {
      if confirmation?.id == id { confirmation?.readiness = .failed(error) }
      return
    }
    guard var asked = confirmation, asked.id == id else { return }
    switch answer {
    case .text(let text):
      (asked.text, asked.readiness) = (text, .ready(needsCode: false))
      asked.changes += readTexts[key].map(text.changes) ?? []
      confirmation = asked
    case .refused(let reason):
      goBack()
      note = TicketAnswer.text(refused: reason)
    }
  }
  /// A screen has shown the whole of what stands above the button of exactly this confirmation.
  public func hasShownAll(_ id: Confirmation.ID) {
    guard let shown = confirmation, shown.id == id else { return }
    if case .ticket(let key) = shown.subject, shown.what == .command(.start) {
      guard let text = shown.text else { return }
      readTexts[key] = text
    }
    confirmation?.isRead = true
  }
  private func enqueue(_ id: ApprovalID, _ work: @escaping @MainActor () async -> Void) {
    let key = UUID()
    questions[id] = (key, Task { [before = questions[id]?.task] in
      await before?.value
      await work()
      if questions[id]?.id == key { questions[id] = nil }
    })
  }
  /// The owner says no, or goes to another decision or page.
  public func goBack() {
    if confirmation?.what == .command(.approve), case .approval(let id) = confirmation?.subject {
      enqueue(id) { [source] in await source.discardQuestion(for: id) }
    }
    (confirmation, note) = (nil, nil)
  }

  public enum ConfirmationStatus: Equatable {
    case current, checking
    case closed(String)
  }
  /// Losing freshness pauses the question. A different answer on either read still closes it.
  public var confirmationStatus: ConfirmationStatus {
    guard let old = confirmation, !isConfirmationValid else { return .current }
    guard case .command(let kind) = old.what else {
      return .closed("There is news about what you sent. Nothing was forgotten.")
    }
    func close(_ reason: String) -> ConfirmationStatus { .closed("\(reason) Nothing was sent.") }
    if case .failed(let problem) = board.state { return close(problem.textOnce) }
    if let problem = command(old.subject)?.problem { return close(problem.textOnce) }
    guard command(old.subject)?.state == .ready else { return close("Another command needs your attention.") }
    switch old.subject {
    case .approval(let id):
      guard let approval = approvals[id] else { return close("The request is no longer open.") }
      if case .failed(let problem) = approval.card.state { return close(problem.textOnce) }
      guard let card = approval.card.state.value else { return .checking }
      if let end = card.end, kind != .withdraw { return close(end.text) }
      if approval.standing == .changed || old.facts != .request(card.digest, card.finalLines) {
        return close("The request has changed. Read it again.")
      }
      if kind == .withdraw {
        if !card.isWithdrawable { return close("This approval can no longer be taken back.") }
      } else {
        let listed = board.state.value?.approvals.first { $0.id == id }
        if listed == nil && board.state.value?.knowsAllApprovals == true {
          return close("The board no longer lists this request.")
        }
        if listed?.isDecidable == false || !card.isDecidable { return close("The factory takes no decision on this request now.") }
        if kind == .approve {
          switch card.change {
          case .shown: if let problem = approval.incompleteChange { return close(problem) }
          case .differs: return close("The change does not match the request.")
          case .none, .unreadable: return close("The change cannot be read.")
          }
        }
        if listed == nil || !board.state.isFresh(at: board.now()) { return .checking }
      }
      if !approval.card.state.isFresh(at: approval.card.now()) { return .checking }
    case .item(let id):
      guard let item = board.state.value?.item(id) else { return close("The board no longer lists this item.") }
      if old.facts != .item(item.record) { return close("The item has changed. Read it again.") }
      if !board.state.isFresh(at: board.now()) { return .checking }
      return close(kind == .resume ? "This run can no longer be resumed." : "This item can no longer be ended.")
    case .ticket(let key):
      if case .failed(let problem) = queue.state { return close(problem.textOnce) }
      if let ticket = listed(key), old.facts != .ticket(ticket) { return close("The ticket has changed. Read it again.") }
      if let hold = startHold(of: key) {
        switch hold {
        case .notCurrent, .trackerSilent: return .checking
        default: return close(hold.text)
        }
      }
    }
    return close("The factory no longer accepts this command from here.")
  }

  /// Why a confirmation that is being checked can't go on: the last question failed. Nil while an answer is on its way.
  public var checkingProblem: String? {
    guard confirmationStatus == .checking, let subject = confirmation?.subject else { return nil }
    let problem: SourceProblem?
    switch subject {
    case .approval(let id): problem = approvals[id]?.card.state.problem ?? board.state.problem
    case .item: problem = board.state.problem
    case .ticket(let key):
      problem = queue.state.problem ?? board.state.problem
      if problem == nil, let hold = startHold(of: key), case .trackerSilent = hold { return "\(hold.text) Nothing was sent." }
    }
    return problem.map { "\($0.text) Nothing was sent." }
  }

  public var isConfirmationValid: Bool { confirmation.map { facts($0.what, $0.subject) == $0.facts } ?? true }

  public func checkConfirmation() {
    guard case .closed(let reason) = confirmationStatus else { return }
    goBack()
    note = reason
  }
  private func facts(_ what: Confirmation.What, _ subject: Subject) -> Confirmation.Facts? {
    guard case .command(let kind) = what else {
      return command(subject).flatMap { $0.state.canGiveUp ? $0.state.command : nil }.map(Confirmation.Facts.sent)
    }
    guard offers(subject).contains(kind) else { return nil }
    return switch subject {
    case .approval(let id): approvals[id]?.card.state.value.map { .request($0.digest, $0.finalLines) }
    case .item(let id): (board.state.value?.item(id)?.record).map(Confirmation.Facts.item)
    case .ticket(let key): listed(key).map(Confirmation.Facts.ticket)
    }
  }

  /// Does what the owner has said yes to in exactly this confirmation. `words` is the code or the reason. It compares once
  /// more what was shown, and between that and the sending nothing else can happen. False when nothing was sent or
  /// forgotten; then `note` says why, unless the confirmation was not the present one or not complete, or is still being checked.
  @discardableResult
  public func carryOut(_ id: Confirmation.ID, _ words: String = "") async -> Bool {
    checkConfirmation()
    guard let confirmation, confirmation.id == id, isConfirmationValid, confirmation.isComplete(words),
      let command = command(confirmation.subject)
    else { return false }
    self.confirmation = nil
    guard let action = confirmation.action(words) else {
      let isForgotten = await command.giveUp()
      if !isForgotten { note = "This device can't stop asking now. Unlock it and try again." }
      tidy()
      return isForgotten
    }
    if case .approval(let id) = confirmation.subject, let approval = approvals[id] {
      await approval.send(action)
    } else {
      await command.send(action)
    }
    await board.refresh()
    if case .ticket(let key) = confirmation.subject {
      await queue.refresh()
      if case .ticket(let seen) = confirmation.facts { await askAgain(key, seen, command) }
    }
    return true
  }
  /// The ticket has changed since the owner read it, and nothing was started. It asks anew and says what is different.
  private func askAgain(_ key: TicketKey, _ seen: TicketQueue.Ticket, _ command: CommandController) async {
    func isHere() -> Bool { confirmation == nil && pages[.ticket(key)] != nil && startHold(of: key) == nil }
    guard case .refused(_, .notAsShown) = command.state, isHere(), await command.dismiss() else { return }
    if isHere() { confirm(.command(.start), about: .ticket(key)) }
    guard confirmation?.subject == .ticket(key), let now = listed(key) else { return note = Refusal.notAsShown.text }
    confirmation?.changes = ["Nothing was started."] + now.changes(since: seen)
  }
}
