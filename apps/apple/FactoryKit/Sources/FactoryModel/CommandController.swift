import Foundation
import Observation

/// Sends one command at a time and keeps what became of it. `FactoryDesk` makes it and is the only one to send with it.
@MainActor @Observable
public final class CommandController {
  public private(set) var state = CommandState.ready
  /// Why this device can't say whether a command from before is waiting. Nothing may be decided then.
  public private(set) var problem: SourceProblem?
  /// The last thing that was done, and when that was learned. It stays after `dismiss`.
  private(set) var done: (kind: FactoryCommand.Kind, digest: Digest, at: Date)?
  @ObservationIgnored private let source: any FactorySource
  /// The owner has read the end, and this device can't put it away now. It stays, for a note that stays brings it back.
  public private(set) var isStuck = false
  public static let stuckText = "This device can't put this message away now. Unlock it, then press OK again."
  @ObservationIgnored private var isLeaving = false
  @ObservationIgnored private let subject: FactoryCommand.Subject?

  /// It takes up a command from before that is not settled: one about `subject`, or any without that.
  init(_ source: any FactorySource, about subject: FactoryCommand.Subject? = nil) {
    self.source = source
    self.subject = subject
  }

  /// Whether a screen offers commands at all.
  public var isAvailable: Bool { source.takesCommands }
  public func offers(_ kind: FactoryCommand.Kind) -> Bool { source.takes(kind) }

  /// Why this ticket can't be started now, or nil.
  public func startHold(
    of ticket: TicketKey, _ board: ScreenController<Board>, _ queue: ScreenController<TicketQueue>
  ) -> StartHold? {
    .now(ticket, board.state, queue.state, at: board.now())
  }
  /// Whether exactly this is still offered: by the newest answers, at this moment, and for what the action has seen. For a
  /// request `ApprovalController` says it.
  func offers(
    _ action: FactoryCommand.Action, _ board: ScreenController<Board>, _ queue: ScreenController<TicketQueue>
  ) -> Bool {
    guard state == .ready, problem == nil, offers(action.kind), subject == nil || subject == action.subject else {
      return false
    }
    func item(_ id: ItemID, _ offer: ItemAction, _ seen: ItemVersion?) -> Bool {
      guard board.state.isFresh(at: board.now()), let item = board.state.value?.item(id), let seen else { return false }
      return item.status.offers.contains(offer) && item.record.version == seen
    }
    return switch action {
    case .start(let key, let seen, _):
      startHold(of: key, board, queue) == nil && seen != nil
        && queue.state.value?.answer?.tickets.first { $0.key == key } == seen
    case .resume(let id, let seen): item(id, .resume, seen)
    case .cancel(let id, let seen, _): item(id, .cancel, seen)
    case .approve, .reject, .withdraw: false
    }
  }
  /// The source still compares what the action has seen. Does nothing while another command is not settled.
  func send(_ action: FactoryCommand.Action) async {
    let command = FactoryCommand(action)
    guard state.apply(.send(command)) else { return }
    do throws(AnswerLost) {
      settle(command, try await source.send(command))
    } catch {
      state.apply(.noAnswer(command.id))
      await ask()
    }
  }
  private func settle(_ command: FactoryCommand, _ answer: CommandAnswer) {
    if state.apply(.answered(command.id, answer)), answer == .done, let digest = command.action.digest {
      done = (command.action.kind, digest, .now)
    }
  }
  func takeUp(_ command: FactoryCommand, _ why: CommandState.Unresolved?) {
    guard state.apply(.found(command)) else { return }
    state.apply(why.map { .unresolved(command.id, $0) } ?? .answered(command.id, .accepted))
  }
  /// The owner has seen elsewhere how this one ended, and its note is gone.
  func seen(_ command: FactoryCommand, _ answer: CommandAnswer) {
    state.apply(.found(command))
    settle(command, answer)
    if state.command?.id == command.id { state.apply(.dismiss) }
  }
  /// The owner has seen how it ended. Its note goes first and then the end, so that it can't come back as a new one. False
  /// when nothing was put away.
  @discardableResult
  public func dismiss() async -> Bool {
    guard !isLeaving, let command = state.command, !state.isUnsettled else { return false }
    isLeaving = true
    defer { isLeaving = false }
    isStuck = await !source.forget(command)
    return !isStuck && state.command == command && state.apply(.dismiss)
  }
  /// The owner no longer waits for the answer and can decide anew. False when this device can't forget it now.
  @discardableResult
  public func giveUp() async -> Bool {
    guard let command = state.command, state.canGiveUp, await source.forget(command) else { return false }
    return state.command == command && state.apply(.giveUp)
  }

  /// Takes up a command from before, and asks what became of one that is not settled. It never sends.
  public func ask() async {
    if state == .ready {
      do throws(SourceProblem) {
        let command = try await source.unsettled().first { subject == nil || $0.action.subject == subject }
        problem = nil
        if let command { state.apply(.found(command)) }
      } catch { problem = error }
    }
    switch state {
    case .accepted(let command, _), .answerUnknown(let command), .unresolved(let command, _):
      do throws(SourceProblem) {
        let answer = try await source.outcome(of: command)
        if let answer { settle(command, answer) } else { state.apply(.unresolved(command.id, .notKnown)) }
      } catch {
        state.apply(.unresolved(command.id, .notAsked(error)))
      }
    case .ready, .sending, .done, .refused: break
    }
  }

  @ObservationIgnored private var readers = 0
  var isFollowing: Bool { readers > 0 }

  /// Asks again and again. A view starts it with `.task`.
  public func run() async {
    readers += 1
    defer { readers -= 1 }
    await ask()
    for await _ in source.changes() { await ask() }
  }
}
