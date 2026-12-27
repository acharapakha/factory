import Foundation

/// What only the page of one item shows. A part that could not be read is nil, and the page says so.
public struct ItemDetail: Hashable, Sendable {
  public let review: Review?
  public let usage: Usage?
  public init(review: Review?, usage: Usage?) {
    self.review = review
    self.usage = usage
  }
}

/// What a second agent said about the finished change. It decides nothing.
public enum Review: Hashable, Sendable {
  public struct Subject: Hashable, Sendable {
    public let run: String
    public let commit: String
    public init(run: String, commit: String) {
      self.run = run
      self.commit = commit
    }
  }
  /// All texts are the agent's own words. A screen shows them as a quote.
  public struct Answer: Hashable, Sendable {
    public struct Reason: Hashable, Sendable {
      public let code: String
      public let text: String
      public let paths: [String]
      public init(code: String, text: String, paths: [String]) {
        self.code = code
        self.text = text
        self.paths = paths
      }
    }
    public enum Verdict: String, Sendable {
      case approve
      case askOwner = "ask_owner"
    }
    public let verdict: Open<Verdict>
    public let summary: String
    public let reasons: [Reason]
    public let lookedAt: [String]
    /// The change that it read.
    public let change: Digest
    public init(verdict: Open<Verdict>, summary: String, reasons: [Reason], lookedAt: [String], change: Digest) {
      self.change = change
      self.verdict = verdict
      self.summary = summary
      self.reasons = reasons
      self.lookedAt = lookedAt
    }
  }
  case none
  case underWay(Subject)
  /// It ended without a valid answer.
  case unanswered(Subject)
  case answered(Subject, Answer)

  /// Whether it may stand beside a decision about this change: it speaks of exactly the one that is shown. A review of
  /// another one, or of one that can't be shown, says nothing about it. Nil is the page of an item, which decides nothing.
  public func isAbout(_ decided: ChangeAnswer?) -> Bool {
    switch (self, decided) {
    case (_, nil): true
    case (.answered(let subject, let answer), .shown(let change)):
      subject.commit == change.commit && answer.change == change.digest
    default: false
    }
  }
  /// What a decision shows in place of an answer that isn't about its change.
  public static let isNotAboutText =
    "This review is not about the change of this request, or nobody can say so. The item's page shows it."
}

/// What the agents of an item used. The cost is recorded nowhere.
public struct Usage: Hashable, Sendable {
  public struct Tokens: Hashable, Sendable {
    /// New and cached input stand apart, because a cached token is far cheaper. Nil is not known.
    public let newInput: Int?
    public let cachedInput: Int?
    public let output: Int
    public init(newInput: Int?, cachedInput: Int?, output: Int) {
      self.newInput = newInput
      self.cachedInput = cachedInput
      self.output = output
    }
  }
  /// Nil when none is counted.
  public let agentTime: Duration?
  /// Nil when none are counted yet.
  public let tokens: Tokens?
  public let turns: Int
  /// Turns that are still at work, failed, or sent no numbers. The tokens lack them.
  public let turnsWithoutTokens: Int
  public init(agentTime: Duration?, tokens: Tokens?, turns: Int, turnsWithoutTokens: Int) {
    self.agentTime = agentTime
    self.tokens = tokens
    self.turns = turns
    self.turnsWithoutTokens = turnsWithoutTokens
  }
}
