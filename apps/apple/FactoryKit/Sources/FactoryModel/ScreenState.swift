import Foundation

/// What a screen has to show. It changes only through `apply`.
public enum ScreenState<Value: Sendable>: Sendable {
  case loading
  case fresh(Value, readAt: Date)
  /// The last answer is old, or the last question failed. Nothing on it may be decided.
  case stale(Value, readAt: Date, problem: SourceProblem?)
  case failed(SourceProblem)

  public enum Event: Sendable {
    case answered(Value, at: Date)
    case problem(SourceProblem)
    /// Time has passed.
    case clock(Date)
    case retry
  }
  /// An answer older than this is shown as old.
  public static var freshFor: TimeInterval { 60 }

  public mutating func apply(_ event: Event) {
    switch (self, event) {
    case (_, .answered(let value, let at)): self = .fresh(value, readAt: at)
    // Whoever is signed out, or asks for something that is gone, sees nothing of it any more.
    case (_, .problem(.signedOut)): self = .failed(.signedOut)
    case (_, .problem(.gone)): self = .failed(.gone)
    // A retry or an outage proves nothing about access. Only an answer can restore it.
    case (.failed(.signedOut), _), (.failed(.gone), _): break
    case (.fresh(let value, let readAt), .problem(let problem)), (.stale(let value, let readAt, _), .problem(let problem)):
      self = .stale(value, readAt: readAt, problem: problem)
    case (.loading, .problem(let problem)), (.failed, .problem(let problem)): self = .failed(problem)
    case (.fresh(let value, let readAt), .clock(let now)) where !isFresh(at: now):
      self = .stale(value, readAt: readAt, problem: nil)
    // What is gone stays so while it is asked again: a list that it left must not show it for that moment.
    case (.failed(.gone), .retry): break
    case (.failed, .retry): self = .loading
    case (_, .clock), (_, .retry): break
    }
  }

  public var value: Value? {
    switch self {
    case .fresh(let value, _), .stale(let value, _, _): value
    case .loading, .failed: nil
    }
  }
  /// Why there is nothing newer, when the last question failed.
  var problem: SourceProblem? {
    switch self {
    case .stale(_, _, let problem): problem
    case .failed(let problem): problem
    case .loading, .fresh: nil
    }
  }
  /// When the shown answer was asked for.
  var readAt: Date? {
    switch self {
    case .fresh(_, let readAt), .stale(_, let readAt, _): readAt
    case .loading, .failed: nil
    }
  }
  public var isFresh: Bool { if case .fresh = self { true } else { false } }
  /// Whether the answer is still young enough at this moment. What is decided asks this, and not when a clock last ticked.
  public func isFresh(at now: Date) -> Bool {
    if case .fresh(_, let readAt) = self { now.timeIntervalSince(readAt) <= Self.freshFor } else { false }
  }
}
extension ScreenState: Equatable where Value: Equatable {}
