import Foundation
import Observation

/// Keeps one screen up to date. A view starts it with `.task { await controller.run() }` and shows `state`.
@MainActor @Observable
public final class ScreenController<Value: Sendable> {
  public private(set) var state = ScreenState<Value>.loading
  public private(set) var isAsking = false

  @ObservationIgnored private let read: @Sendable () async throws(SourceProblem) -> Value
  @ObservationIgnored private let changes: @Sendable () -> AsyncStream<Void>
  @ObservationIgnored let now: @Sendable () -> Date
  @ObservationIgnored private var question: Task<Void, Never>?

  public init(
    changes: @escaping @Sendable () -> AsyncStream<Void>, now: @escaping @Sendable () -> Date = { Date() },
    read: @escaping @Sendable () async throws(SourceProblem) -> Value
  ) {
    self.changes = changes
    self.now = now
    self.read = read
  }

  /// Asks now and at each sign of the source, until the view is gone.
  public func run() async {
    let aging = Task { [weak self] in
      while !Task.isCancelled {
        try? await Task.sleep(for: .seconds(5))
        self?.look()
      }
    }
    defer { aging.cancel() }
    look()
    await refresh()
    for await _ in changes() { await refresh() }
  }

  /// Asks now. Whoever asks while a question is open waits for the same answer.
  public func refresh() async {
    if let question { return await question.value }
    state.apply(.retry)
    isAsking = true
    let asked = Task { [read, now] in
      // The time of the question, so that the value is never older than it seems.
      let at = now()
      do throws(SourceProblem) {
        let value = try await read()
        state.apply(.answered(value, at: at))
        // An answer can take so long that it is old when it comes.
        look()
      } catch {
        state.apply(.problem(error))
      }
      isAsking = false
      question = nil
    }
    question = asked
    await asked.value
  }

  /// Marks an answer that has become old. `run` does this by itself.
  public func look() { state.apply(.clock(now())) }
}

extension ScreenController where Value == Board {
  public static func board(_ source: any FactorySource) -> ScreenController {
    ScreenController(changes: source.changes) { () throws(SourceProblem) in try await source.board() }
  }
}
extension ScreenController where Value == TicketQueue {
  public static func queue(_ source: any FactorySource) -> ScreenController {
    ScreenController(changes: source.changes) { () throws(SourceProblem) in try await source.queue(.whenOld) }
  }
}
extension ScreenController where Value == ItemDetail {
  public static func detail(of item: ItemID, _ source: any FactorySource) -> ScreenController {
    ScreenController(changes: source.changes) { () throws(SourceProblem) in try await source.detail(of: item) }
  }
}
extension ScreenController where Value == ApprovalCard {
  public static func approval(_ id: ApprovalID, _ source: any FactorySource) -> ScreenController {
    ScreenController(changes: source.changes) { () throws(SourceProblem) in try await source.approval(id) }
  }
}
