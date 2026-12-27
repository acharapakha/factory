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
  /// A ticket that is started is no longer listed.
  private var tickets: [TicketKey: TicketQueue.Ticket] = [:]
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
  }

  /// Keeps the board up to date and asks about all that is outstanding, whatever page is open. The app starts it once.
  public func run() async {
    async let reading: Void = board.run()
    for await _ in source.changes() { await follow() }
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
      if case .ticket(let key) = subject { tickets[key] = ticket(key) }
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
  /// As listed, or as it was when it was opened.
  public func ticket(_ key: TicketKey) -> TicketQueue.Ticket? { listed(key) ?? tickets[key] }
  public func title(of subject: Subject) -> String {
    switch subject {
    case .approval(let id): approvals[id]?.title ?? "Request \(id)"
    case .item(let id): board.state.value?.item(id)?.title ?? "Item \(id)"
    case .ticket(let key): ticket(key)?.title ?? "Ticket \(key)"
    }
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
    approvals = approvals.filter { pages[.approval($0)] != nil || isOutstanding($1) }
    commands = commands.filter { pages[$0] != nil || $1.state != .ready }
    tickets = tickets.filter { commands[.ticket($0.key)] != nil }
  }
  func follow() async {
    for command in approvals.values.map(\.command) + commands.values where command.state.isUnsettled {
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
      case .ticket(let key): [.start(key, seen: listed(key))]
      case .approval: []
      }
    return Set(actions.filter { command.offers($0, board, queue) }.map(\.kind))
  }

  /// Begins to ask for a yes, about what is shown now. Without an offer there is no confirmation.
  public func confirm(_ what: Confirmation.What, about subject: Subject) {
    goBack()
    guard let facts = facts(what, subject) else { return }
    let isApproval = what == .command(.approve)
    let mine = Confirmation(
      what: what, subject: subject, facts: facts, readiness: isApproval ? .asking : .ready(needsCode: false))
    confirmation = mine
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

  /// Whether what is being confirmed is still as it was shown, and still offered. A view calls `checkConfirmation` when it
  /// changes.
  public var isConfirmationValid: Bool { confirmation.map { facts($0.what, $0.subject) == $0.facts } ?? true }
  /// Closes a confirmation that no longer fits, and says why.
  public func checkConfirmation() {
    guard !isConfirmationValid, let old = confirmation else { return }
    goBack()
    note =
      old.what == .giveUp
      ? "The confirmation was closed, because there is news about what you sent. Nothing was forgotten."
      : facts(old.what, old.subject) == nil
        ? "The confirmation was closed, because this is not offered any more. Nothing was sent."
        : "The confirmation was closed, because this has changed since you opened it. Nothing was sent. Read it again."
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
  /// forgotten; then `note` says why, unless the confirmation was not the present one or not complete.
  @discardableResult
  public func carryOut(_ id: Confirmation.ID, _ words: String = "") async -> Bool {
    checkConfirmation()
    guard let confirmation, confirmation.id == id, confirmation.isComplete(words),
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
    if case .ticket = confirmation.subject { await queue.refresh() }
    return true
  }
}
