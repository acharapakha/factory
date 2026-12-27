import Foundation
import Observation

/// Sends one command at a time and keeps what became of it.
@MainActor @Observable
public final class CommandController {
  public private(set) var state = CommandState.ready
  /// Why this device can't say whether a command from before is waiting. Nothing may be decided then.
  public private(set) var problem: SourceProblem?
  @ObservationIgnored private let source: any FactorySource
  @ObservationIgnored private var dismissal: Task<Void, Never>?
  @ObservationIgnored private let subject: FactoryCommand.Subject?

  /// It takes up a command from before that is not settled: one about `subject`, or any without that.
  public init(_ source: any FactorySource, about subject: FactoryCommand.Subject? = nil) {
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
  /// Whether exactly this is still offered: by the newest answers, at this moment. A confirmation shows its button by it
  /// and closes when it turns false, which it also does when the item or ticket is no longer what the action has seen.
  /// For a request `ApprovalController.offers` says it.
  public func offers(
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
    case .start(let key, let seen):
      startHold(of: key, board, queue) == nil && seen != nil
        && queue.state.value?.answer?.tickets.first { $0.key == key } == seen
    case .resume(let id, let seen): item(id, .resume, seen)
    case .cancel(let id, let seen, _): item(id, .cancel, seen)
    case .approve, .reject, .withdraw: false
    }
  }
  /// Sends what the owner has confirmed. False when it was no longer offered, and then nothing was sent.
  @discardableResult
  public func send(
    _ action: FactoryCommand.Action, _ board: ScreenController<Board>, _ queue: ScreenController<TicketQueue>
  ) async -> Bool {
    guard offers(action, board, queue) else { return false }
    await send(action)
    return true
  }

  /// Sends without a look at the board; the source still compares what the action has seen. Does nothing while another command is not settled.
  public func send(_ action: FactoryCommand.Action) async {
    let command = FactoryCommand(action)
    guard state.apply(.send(command)) else { return }
    do throws(AnswerLost) {
      state.apply(.answered(command.id, try await source.send(command)))
    } catch {
      state.apply(.noAnswer(command.id))
      await ask()
    }
  }
  /// The owner has seen how it ended. Only now its note goes.
  public func dismiss() {
    guard let command = state.command, state.apply(.dismiss) else { return }
    dismissal = Task { [source, dismissal] in
      await dismissal?.value
      _ = await source.forget(command)
    }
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
      await dismissal?.value
      do throws(SourceProblem) {
        let command = try await source.unsettled().first { subject == nil || $0.action.subject == subject }
        problem = nil
        if let command { state.apply(.found(command)) }
      } catch { problem = error }
    }
    switch state {
    case .accepted(let command), .answerUnknown(let command), .unresolved(let command, _):
      do throws(SourceProblem) {
        let answer = try await source.outcome(of: command)
        state.apply(answer.map { .answered(command.id, $0) } ?? .unresolved(command.id, .notKnown))
      } catch {
        state.apply(.unresolved(command.id, .notAsked(error)))
      }
    case .ready, .sending, .done, .refused: break
    }
  }

  /// Asks again and again. A view starts it with `.task`.
  public func run() async {
    await ask()
    for await _ in source.changes() { await ask() }
  }
}
