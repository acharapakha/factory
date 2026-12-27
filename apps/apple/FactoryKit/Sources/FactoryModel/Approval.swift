import Foundation

/// Whether a rule of the factory found something in the change that always waits for the owner.
public enum Critical: Hashable, Sendable {
  public struct Hit: Hashable, Sendable {
    public let rule: String
    public let reason: String
    public let subjects: [String]
    /// Can be more than `subjects` names.
    public let subjectCount: Int
    public init(rule: String, reason: String, subjects: [String], subjectCount: Int) {
      self.rule = rule
      self.reason = reason
      self.subjects = subjects
      self.subjectCount = subjectCount
    }
  }
  case critical([Hit])
  case notCritical
  /// Nobody can say. A screen treats it like critical.
  case unknown
}

/// An open request, as a list shows it.
public struct ApprovalSummary: Identifiable, Hashable, Sendable {
  public let id: ApprovalID
  public let item: ItemID?
  public let title: String
  public let askedAt: Date
  public let critical: Critical
  public let digest: Digest
  /// Whether the factory takes a decision on it now.
  public let isDecidable: Bool
  public init(
    id: ApprovalID, item: ItemID?, title: String, askedAt: Date, critical: Critical, digest: Digest, isDecidable: Bool
  ) {
    self.id = id
    self.item = item
    self.title = title
    self.askedAt = askedAt
    self.critical = critical
    self.digest = digest
    self.isDecidable = isDecidable
  }
}

/// How a request was closed. Only `approved` and `used` may look like a yes.
public enum ApprovalEnd: Hashable, Sendable {
  case approved
  /// It was approved, and the factory has acted on it.
  case used
  case denied
  case expired
  /// The approval was taken back.
  case withdrawn
  /// The change, a rule or its item is no longer what the request was about.
  case voided
  /// It is gone, or this app doesn't know the word that the factory has for it.
  case unknown
}

/// All that belongs to one digest: what the owner reads before a decision.
public struct ApprovalCard: Identifiable, Hashable, Sendable {
  /// One fact of what an approval would do.
  public struct Line: Hashable, Sendable {
    public let text: String
    /// Not one of the lines that are known to be harmless. It stands where it is read before a decision.
    public let isWarning: Bool
  }
  public struct Step: Identifiable, Hashable, Sendable {
    public let id: String
    public let action: String
    public let target: String
    public let revision: String?
    public let commit: String?
    /// What is checked right before the step.
    public let conditions: [String]
    public init(id: String, action: String, target: String, revision: String?, commit: String?, conditions: [String]) {
      self.id = id
      self.action = action
      self.target = target
      self.revision = revision
      self.commit = commit
      self.conditions = conditions
    }
  }
  public struct Evidence: Hashable, Sendable {
    public let name: String
    public let digest: Digest
    public init(name: String, digest: Digest) {
      self.name = name
      self.digest = digest
    }
  }

  public let id: ApprovalID
  public let digest: Digest
  public let title: String
  /// Nil while it waits for a decision.
  public let end: ApprovalEnd?
  public var isPending: Bool { end == nil }
  public let isDecidable: Bool
  /// It is approved, and that can still be taken back.
  public let isWithdrawable: Bool
  public let critical: Critical
  /// What the factory says of it and, last, a warning of this app when the number of files doesn't fit the change.
  public let lines: [Line]
  /// Holds text that comes from outside.
  public let isUntrusted: Bool
  public let steps: [Step]
  public let evidence: [Evidence]
  public let change: ChangeAnswer

  /// What the factory itself says about the checks: which must pass, and how they stand now.
  public let checks: [Line]
  public let warnings: [Line]
  /// What else the factory says, without its words about what is critical. Those are in `finalLines`, with more to them.
  public let otherLines: [Line]
  /// What stands beside the last yes, for the page above can be scrolled anywhere: what speaks against it, and then what
  /// is done, where, how and after which checks. A critical finding names what it is about and how much more there is.
  public let finalLines: [Line]

  /// `would` is the factory's own text, one fact per line.
  public init(
    id: ApprovalID, digest: Digest, title: String, end: ApprovalEnd?, isDecidable: Bool, critical: Critical,
    would: String, isUntrusted: Bool, steps: [Step], evidence: [Evidence], change: ChangeAnswer,
    isWithdrawable: Bool = false
  ) {
    self.id = id
    self.digest = digest
    self.title = title
    self.end = end
    self.isDecidable = isDecidable
    self.isWithdrawable = isWithdrawable
    self.critical = critical
    let said = if case .critical = critical { true } else { false }
    let texts = would.split(separator: "\n", omittingEmptySubsequences: false).map { written(String($0)) }
    let count = if case .shown(let change) = change { CardLines.countPoint(texts, files: change.fileCount) } else { String?.none }
    let lines =
      zip(texts, CardLines.warnings(in: texts, saidCritical: said)).map { Line(text: $0, isWarning: $1) }
      + (count.map { [Line(text: $0, isWarning: true)] } ?? [])
    let warnings = lines.filter(\.isWarning)
    self.lines = lines
    self.warnings = warnings
    let critical = said ? CardLines.critical(in: texts) : nil
    otherLines = lines.enumerated().filter { !$1.isWarning && critical?.contains($0) != true }.map(\.element)
    // A card can have thousands of lines and a screen reads these often, so they are worked out once.
    checks = lines.suffix(from: min(CardLines.own(in: texts).startIndex, lines.endIndex))
      .filter { $0.text.hasPrefix("Checks before the merge: ") || $0.text.hasPrefix("Checks now: ") }
    let found =
      switch self.critical {
      case .critical(let hits): CardLines.critical(hits, in: texts)
      case .unknown: ["Nobody can say whether this is critical."]
      case .notCritical: [String]()
      }
    // The factory's own lines name the branch and the way of the merge. `steps` say less, but always something.
    let own = CardLines.operations(in: texts)
    finalLines =
      (found + warnings.map(\.text)).map { Line(text: $0, isWarning: true) }
      + (own.isEmpty ? steps.enumerated().map { "\($0 + 1). \($1.inShort)" } : own).map { Line(text: $0, isWarning: false) }
    self.isUntrusted = isUntrusted
    self.steps = steps
    self.evidence = evidence
    self.change = change
  }
}

extension ApprovalCard.Step {
  fileprivate var inShort: String {
    let place = [target, revision, commit.map { "commit \($0.prefix(12))" }].compactMap(\.self).joined(separator: ", ")
    return "\(action): \(place)\(conditions.isEmpty ? "" : ", if \(conditions.joined(separator: " and "))")"
  }
}

/// Which lines of a request are no warning. The patterns are the board's own.
enum CardLines {
  private struct Rule {
    let line: NSRegularExpression
    let below: NSRegularExpression?
  }
  private static let rules = Words.harmlessLines.map { Rule(line: made($0.line), below: $0.below.map(made)) }
  private static let files = made(Words.filesLine)
  private static let critical = made(Words.criticalLine)

  private static func made(_ pattern: String) -> NSRegularExpression {
    // The patterns are written by a script, and the first test that reads a card would stop here.
    try! NSRegularExpression(pattern: pattern)
  }
  private static func matches(_ pattern: NSRegularExpression, _ line: String) -> Bool {
    pattern.firstMatch(in: line, range: NSRange(line.startIndex..., in: line)) != nil
  }

  /// The factory's own lines, below the start of its list of steps. Text from outside stands in quotation marks or below
  /// the line it belongs to, so none of it can begin such a list. The last one counts all the same.
  static func own(in lines: [String]) -> ArraySlice<String> {
    lines.lastIndex(of: "Do these steps, each at most once:").map { lines[$0...].dropFirst() } ?? lines.suffix(0)
  }
  static func operations(in lines: [String]) -> [String] {
    let own = own(in: lines)
    let steps = own.prefix { $0.contains(/^[0-9]+\.\s/) }
    return steps.isEmpty ? [] : steps + own.filter { $0.hasPrefix("Checks before the merge: ") || $0 == "Checks now: passed." }
  }

  /// A warning when the request doesn't say how many files its change has, or says another number.
  static func countPoint(_ lines: [String], files count: Int) -> String? {
    let said = lines.lazy.compactMap { line in
      files.firstMatch(in: line, range: NSRange(line.startIndex..., in: line))
        .flatMap { Range($0.range(at: 1), in: line) }.map { String(line[$0]) }
    }.first
    if let said, Int(said) == count { return nil }
    let says = said.map { "speaks of \(Int($0).map(String.init) ?? $0) changed files" } ?? "doesn't say how many files it changes"
    return "The request \(says), and the change has \(count). Don't approve it before you know why."
  }

  /// Where the factory's own words about what is critical stand.
  static func critical(in lines: [String]) -> Range<Int>? {
    guard let start = lines.firstIndex(where: { matches(critical, $0) }) else { return nil }
    return start..<(lines[(start + 1)...].firstIndex { !$0.hasPrefix(" ") } ?? lines.endIndex)
  }
  /// The factory's own words about what is critical, whole, with what they leave out of `hits`: the paths that a rule
  /// found, and how many more there are.
  static func critical(_ hits: [Critical.Hit], in lines: [String]) -> [String] {
    guard let block = critical(in: lines) else {
      return hits.flatMap { ["Critical: \($0.reason)"] + subjects(of: $0, said: []) }
    }
    var said = Array(lines[block])
    for hit in hits {
      let head = "  \(hit.rule): \(hit.reason)"
      let at = said.firstIndex(of: head) ?? said.firstIndex(of: "  \(hit.reason)") ?? said.endIndex
      if at == said.endIndex { said.append(head) }
      let below = at + 1..<(said[(at + 1)...].firstIndex { !$0.hasPrefix("    ") } ?? said.endIndex)
      said.replaceSubrange(below, with: subjects(of: hit, said: Array(said[below])))
    }
    return said
  }
  /// The lines below one finding. `said` are those that the factory wrote there.
  private static func subjects(of hit: Critical.Hit, said: [String]) -> [String] {
    var (named, more, other) = ([String](), 0, [String]())
    for line in said {
      if let count = line.wholeMatch(of: /\ {4}and ([0-9]+) more/).flatMap({ Int($0.1) }) { more = count }
      else if line.hasPrefix("    \"") { named.append(line) } else { other.append(line) }
    }
    // The factory counted those that it left out itself. Of them, some can be known here.
    let count = max(hit.subjectCount, named.count + more)
    // The factory doubles a backslash in its quotes.
    let known = Set(named.map { $0.replacing("\\\\", with: "\\") })
    named += hit.subjects.map { "    \(inQuotes($0))" }.filter { !known.contains($0) }
    return other + named + (count > named.count ? ["    and \(count - named.count) more"] : [])
  }

  /// Lines below a warning belong to it.
  static func warnings(in lines: [String], saidCritical: Bool) -> [Bool] {
    var below: (String) -> Bool = { _ in true }
    return lines.map { line in
      if line.hasPrefix(" ") { return below(line) }
      let isCritical = saidCritical && matches(critical, line)
      let rule = rules.first { matches($0.line, line) }
      below = { each in !isCritical && !(rule?.below.map { matches($0, each) } ?? false) }
      return !isCritical && rule == nil
    }
  }
}

/// How the factory wants an approval confirmed.
public enum ApprovalQuestion: Hashable, Sendable {
  /// The owner says yes to exactly this digest.
  case yes
  /// A one-time code from the owner's authenticator.
  case code
}
