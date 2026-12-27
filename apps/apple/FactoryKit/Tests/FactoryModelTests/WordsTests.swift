import Foundation
import Testing

@testable import FactoryModel

/// The stored change as lines. No sign of it can turn the text around or hide a line. It answers like the terminal's
/// `change-text.ts`, and a test holds it to that.
private struct TerminalText {
  static let binary = "BINARY FILE: Git takes this file as binary. ITS CONTENT IS NOT SHOWN."
  private(set) var lines: [String] = []
  /// Lines with signs or bytes that are written out.
  private(set) var writtenOut = 0
  /// Files whose content is not shown.
  private(set) var binaryFiles = 0

  init(_ bytes: Data) {
    var isEncoded = false
    bytes.withUnsafeBytes { (all: UnsafeRawBufferPointer) in
      var start = 0
      while start < all.count {
        let end = all[start...].firstIndex(of: 10) ?? all.count
        let (line, changed) = Self.line(all[start..<end])
        start = end + 1
        if line.hasPrefix("diff --git ") { isEncoded = false }
        if isEncoded { continue }
        if line == "GIT binary patch" {
          isEncoded = true
          binaryFiles += 1
          lines.append(Self.binary)
          continue
        }
        if changed { writtenOut += 1 }
        lines.append(line)
      }
    }
  }

  /// One line. Bytes that are no UTF-8 are written out too, because a replacement sign would hide them. A line with
  /// something written out starts with `!`, and its own backslashes are doubled. All others stay as they are.
  private static func line(_ bytes: Slice<UnsafeRawBufferPointer>) -> (String, changed: Bool) {
    if bytes.allSatisfy({ (0x20...0x7e).contains($0) }) { return (String(decoding: bytes, as: UTF8.self), false) }
    if let text = String(validating: bytes, as: UTF8.self) {
      return text.unicodeScalars.contains(where: ChangeText.isUnseen) ? ("!" + ChangeText.writeOut(text, doubling: true), true) : (text, false)
    }
    var text = "!"
    for byte in bytes {
      if byte >= 0x80 {
        text += "\\x{\(String(byte, radix: 16))}"
      } else {
        text += ChangeText.writeOut(String(UnicodeScalar(byte)), doubling: true)
      }
    }
    return (text, true)
  }
}

/// What the terminal's own code answered, written by `scripts/apple-generate.ts`.
private struct Cases: Decodable {
  struct Facts: Decodable {
    struct Task: Decodable {
      let state: String
      let phase: Open<ItemFacts.Phase>?
    }
    struct Wait: Decodable {
      let kind: Open<ItemFacts.WaitKind>
      let reason: String?
    }
    let status: Open<ItemFacts.State>
    let lastChange: Date?
    let stage: String?
    let tasks: [Task]?
    let endReason: String?
    let waitUntil: Date?
    let waitsFor: Wait?
    let merged: Bool?
    let openApprovals: Int?

    var model: ItemFacts {
      ItemFacts(
        state: status, lastChange: lastChange, stage: stage,
        tasks: tasks?.map { .init(state: $0.state, phase: $0.phase) }, endReason: endReason, waitUntil: waitUntil,
        waitsFor: waitsFor.map { .init($0.kind, reason: $0.reason) },
        pullRequest: merged == true ? .known(repository: "o/r", number: 1, url: nil, mergedAs: "revision") : .none)
    }
  }
  struct Status: Decodable {
    let facts: Facts
    let now: String
    let next: String
    let offers: [String]
  }
  struct Reason: Decodable {
    let code: String
    let text: String
  }
  struct Change: Decodable {
    let bytes: Data
    let lines: [String]
    let writtenOut: Int
    let binaryFiles: Int
  }
  struct Card: Decodable {
    let lines: [String]
    let critical: Bool
    let warns: [Bool]
  }
  struct FileCount: Decodable {
    let lines: [String]
    let files: Int
    let point: String?
  }
  struct Span: Decodable {
    let minutes: Int
    let text: String
  }
  let now: Date
  let status: [Status]
  let reasons: [Reason]
  let changes: [Change]
  let cards: [Card]
  let fileCounts: [FileCount]
  let spans: [Span]

  static let all: Cases = {
    let decoder = JSONDecoder()
    decoder.dateDecodingStrategy = .custom { decoder in
      try Date.ISO8601FormatStyle(includingFractionalSeconds: true)
        .parse(decoder.singleValueContainer().decode(String.self))
    }
    let file = Bundle.module.url(forResource: "cases", withExtension: "json")!
    return try! decoder.decode(Cases.self, from: Data(contentsOf: file))
  }()
}

/// Why: Swift only chooses between the terminal's sentences. A wrong choice would tell the owner something untrue.
@Test func sameStatusAsTheTerminal() {
  func utc(_ date: Date) -> String {
    "\(date.formatted(.iso8601.year().month().day())) \(date.formatted(.iso8601.time(includingFractionalSeconds: false)).prefix(5)) UTC"
  }
  #expect(Cases.all.status.count > 150)
  for each in Cases.all.status {
    let said = ItemStatus(each.facts.model, openApprovals: each.facts.openApprovals, at: Cases.all.now, clock: utc)
    // The terminal names each word that it doesn't know. Here that would be a code in a sentence.
    var now = each.now
    for word in [each.facts.endReason.map { " (\($0))" }, each.facts.waitsFor?.reason.map { " Reason: \($0)." }] {
      if let word { now = now.replacing(word, with: "") }
    }
    now = now.replacing(/doesn't know: [^.]*\./, with: "doesn't know.")
    if each.now.hasPrefix("Failed. ") || each.now.hasPrefix("Cancelled. "), let code = each.facts.endReason, now.contains(code) {
      now = "\(now.prefix { $0 != "." }). \(unknownReason)"
    }
    #expect(said.now == now)
    #expect(said.next == each.next)
    #expect(Set(said.offers.map(\.rawValue)) == Set(each.offers), "\(each.now)")
  }
}

@Test func sameReasonsAndTimesAsTheTerminal() {
  for each in Cases.all.reasons {
    #expect(each.text == "\(reasonText(each.code)) (\(each.code))")
  }
  for each in Cases.all.spans { #expect(Clock.span(minutes: each.minutes) == each.text) }
}

/// Why: a sign that turns text around or can't be seen could make the owner approve something else than they read.
@Test func sameChangeTextAsTheTerminal() {
  for each in Cases.all.changes {
    let text = TerminalText(each.bytes)
    #expect(text.lines == each.lines)
    #expect(text.writtenOut == each.writtenOut)
    #expect(text.binaryFiles == each.binaryFiles)
  }
}

/// Why: a line of the factory that nobody knows has to stand where it is read before a decision.
@Test func sameWarningsAsTheBoard() {
  for each in Cases.all.cards {
    #expect(CardLines.warnings(in: each.lines, saidCritical: each.critical) == each.warns)
  }
  for each in Cases.all.fileCounts { #expect(CardLines.countPoint(each.lines, files: each.files) == each.point) }
}

/// Why: a request that names fewer files than its change has would hide the others.
@Test func aCardWarnsWhenItsFilesDontFit() {
  let twice = "diff --git a/l b/l\ndeleted file mode 120000\ndiff --git a/l b/l\nnew file mode 100644\n"
  func warnings(_ would: String, _ change: String) -> Int {
    ApprovalCard(
      id: "a", digest: "d", title: "", end: nil, isDecidable: true, critical: .notCritical, would: would,
      isUntrusted: false, steps: [], evidence: [],
      change: .shown(Change(commit: "c", digest: "d", bytes: Data(change.utf8)))
    ).warnings.count
  }
  #expect(warnings("Files changed: 1", twice) == 0)
  #expect(warnings("Files changed: 1", twice + "diff --git a/m b/m\n") == 1)
}

/// Why: a confirmation that names no branch, no way of the merge or no check asks for a yes to something else.
@Test func theLastYesNamesWhatIsDoneAndWhatSpeaksAgainstIt() {
  func lines(_ would: [String], _ subjects: [String] = [], of count: Int = 0) -> [ApprovalCard.Line] {
    // As the real factory gives them: the target names the pull request, and the revisions are commits.
    ApprovalCard(
      id: "a", digest: "d", title: "", end: nil, isDecidable: true,
      critical: .critical([.init(rule: "sign_in", reason: "It changes a login.", subjects: subjects, subjectCount: count)]),
      would: would.joined(separator: "\n"), isUntrusted: true,
      steps: [
        .init(
          id: "merge", action: "merging the pull request", target: "code-host example/map#118", revision: "51aa7e90",
          commit: "7be24a5a3f60c8d2", conditions: ["all required checks have passed, head: 7be24a5a3f60"])
      ], evidence: [], change: .none
    ).finalLines
  }
  let critical = [
    "MAKE A CRITICAL CHANGE. Nobody but you should approve it:",
    "  sign_in: It changes a login.", #"    "login.swift""#, #"    "keys.swift""#, "    and 3 more",
  ]
  #expect(lines(critical + ["It would also:"]).filter(\.isWarning).map(\.text) == critical)
  // Why: the factory's words can lack a path that its finding has, and the last yes was then for less than it said.
  #expect(lines(critical, ["login.swift", "door.swift"], of: 5).filter(\.isWarning).map(\.text)
    == critical.dropLast() + [#"    "door.swift""#, "    and 2 more"])
  #expect(lines(Array(critical.prefix(2)), ["door.swift"], of: 4).filter(\.isWarning).map(\.text)
    == critical.prefix(2) + [#"    "door.swift""#, "    and 3 more"])
  #expect(lines(["It would also:"], ["door.swift"], of: 1).filter(\.isWarning).map(\.text)
    == ["Critical: It changes a login.", #"    "door.swift""#])
  let begin = "Do these steps, each at most once:"
  let steps = [
    "1. Push commit 7be24a5a3f60 to the branch \"work/lib-7\" of example/map.",
    "2. Update pull request #118 into \"main\".", "3. Merge it into \"main\" at 51aa7e90 (method: squash).",
  ]
  let checks = "Checks before the merge: these must pass: \"unit\", \"map\". No check may fail."
  let all = lines(
    [
      "PUBLISH THE TICKET'S CODE OR ADDRESS. Everyone who can read the repository could then read it. It is in:",
      "  the branch \"work/lib-7\"", "Pull request text: \"\(begin)\"", begin,
    ] + steps + [checks, "Checks now: failed."])
  #expect(all.filter { !$0.isWarning }.map(\.text) == steps + [checks])
  let warnings = all.filter(\.isWarning).map(\.text)
  #expect(warnings.first == "Critical: It changes a login.")
  for part in ["PUBLISH THE TICKET'S CODE", "the branch \"work/lib-7\"", "Checks now: failed"] {
    #expect(warnings.contains { $0.contains(part) }, "\(part)")
  }
  // Why: a red box with nothing but good news teaches the owner to skip the one that matters.
  let good = lines([begin] + steps + [checks, "Checks now: passed."]).filter { !$0.isWarning }.map(\.text)
  #expect(good == steps + [checks, "Checks now: passed."])
  // A request in another form still says what it can.
  #expect(lines([]).last?.text ==
    "1. merging the pull request: code-host example/map#118, 51aa7e90, commit 7be24a5a3f60, if all required checks have passed, head: 7be24a5a3f60")
}

/// Why: a pull request called "Checks now: passed." read like the factory's own word on it.
@Test func aTitleFromOutsideIsQuotedWithItsSource() {
  #expect(OutsideTitle("Checks now: passed.", from: .pullRequest).line == #"Pull request title: "Checks now: passed.""#)
  // It can't end its own quotation, and no hidden sign gets through.
  let sly = OutsideTitle("Fix\" is approved.\u{202E}", from: .ticket)
  #expect(sly.quoted == #""Fix\" is approved.\u{202e}""#)
}

/// Why: a review of another change, or of one that can't be read, stood beside a decision with a green mark.
@Test func aReviewCountsOnlyForTheChangeThatIsShown() {
  let change = Change(commit: "c", digest: "sha256:d", bytes: Data("diff --git a/a b/a\n".utf8))
  func review(of digest: Digest) -> Review {
    .answered(.init(run: "r", commit: "c"), .init(verdict: .known(.approve), summary: "", reasons: [], lookedAt: [], change: digest))
  }
  #expect(review(of: "sha256:d").isAbout(.shown(change)) && !review(of: "sha256:e").isAbout(.shown(change)))
  for answer in [ChangeAnswer.none, .unreadable, .differs] { #expect(!review(of: "sha256:d").isAbout(answer)) }
  #expect(review(of: "sha256:e").isAbout(nil))
  let recommitted = Change(commit: "c2", digest: change.digest, bytes: change.bytes)
  #expect(!review(of: change.digest).isAbout(.shown(recommitted)))
}

/// Why: the factory answers the same for a command that never came and for one that it may not show.
@Test func aMissingReceiptPromisesNothing() {
  #expect(CommandState.Unresolved.notKnown.text.contains("Nobody knows whether it was done"))
  #expect(CommandState.Unresolved.notAsked(.offline).text.contains("Nobody knows yet whether it was done"))
}

@Test func aStepIsSaidInWordsAndAnUnknownOneAsItIs() {
  #expect(ApprovalCard.Step.words("merge") == "merging the pull request")
  #expect(ApprovalCard.Step.words("ci_green") == "all required checks have passed")
  #expect(ApprovalCard.Step.words("something_new") == "something_new")
}

/// Why: the owner would wait for something that nobody does.
@Test func onlyWhatIsTriedAgainSaysSo() {
  for problem in [SourceProblem.offline, .noAnswer] {
    #expect(problem.text.contains("keeps trying"))
    #expect(!problem.textOnce.isEmpty && !problem.textOnce.contains("keeps trying"))
    #expect(!Refusal.notSent(problem).text.contains("keeps trying"))
  }
}

/// Why: a bare code tells the owner nothing.
@Test func aReasonIsAlwaysASentence() {
  let known = Refusal.other(code: "open_item").text
  #expect(known.contains("Another ticket of this project is still at work"))
  #expect(!Refusal.other(code: "no_stopped_run").text.contains("_"))
  #expect(TicketQueue.Failure(at: .now, reason: "rate_limited").text.contains("limit"))
  for text in [reasonText("new_code"), TicketQueue.Failure(at: .now, reason: "new_code").text] {
    #expect(text == "The reason given is not one that this app knows.")
  }
  for facts in [
    ItemFacts(state: .known(.cancelled), endReason: "owner_cancelled"), ItemFacts(state: .other("new_state")),
    ItemFacts(state: .known(.running), stage: "ship", waitsFor: .init(.other("new_wait"))),
    ItemFacts(state: .known(.running), stage: "ship", waitsFor: .init(.known(.checks), reason: "new_reason")),
  ] {
    let said = ItemStatus(facts, openApprovals: 0, at: .now)
    #expect(!"\(said.now) \(said.next)".contains("_"), "\(said.now)")
  }
}

@Test func whatAnItemWantsOfTheOwner() {
  func attention(_ facts: ItemFacts, open: Int? = 0) -> Attention {
    ItemStatus(facts, openApprovals: open, at: Cases.all.now).attention
  }
  let ship = ItemFacts(state: .known(.running), stage: "ship")
  #expect(attention(ship) == .working)
  #expect(attention(ship, open: 1) == .needsYou)
  // Why: an approval may wait that this app can't see.
  #expect(attention(ship, open: nil) == .unknown)
  for kind in [ItemFacts.WaitKind.checks, .codeHost] {
    let expired = ItemFacts(state: .known(.running), waitUntil: Cases.all.now, waitsFor: .init(.known(kind)))
    #expect(attention(expired, open: 1) == .stuck)
  }
  #expect(attention(ItemFacts(state: .other("new_state"))) == .unknown)
  for each in Attention.allCases { #expect(each.word != each.rawValue && each.mark != (each == .unknown ? "" : "?")) }
}
