// No release has a made-up factory in it.
#if DEBUG
import FactoryModel
import Foundation

/// Made-up work of a made-up project that keeps a map of public libraries. All times are counted back from the start.
struct Fixtures {
  let start: Date

  func ago(minutes: Double) -> Date { start.addingTimeInterval(-minutes * 60) }

  private func pull(_ number: Int, merged: String? = nil) -> PullRequest {
    .known(
      repository: "example/library-map", number: number,
      url: URL(string: "https://example.com/library-map/pull/\(number)"), mergedAs: merged)
  }
  private func item(
    _ number: Int, _ title: String?, started: Double, _ facts: ItemFacts
  ) -> ItemRecord {
    let id = ItemID("item-\(number)")
    return ItemRecord(
      id: id, ticket: TicketKey("LIB-\(number)"), title: title, startedAt: ago(minutes: started), facts: facts,
      version: Self.version(1, id, facts))
  }
  /// The one run of an item keeps its name.
  static func version(_ revision: Int, _ id: ItemID, _ facts: ItemFacts) -> ItemVersion {
    let isStopped = facts.tasks?.contains { $0.phase == .known(.stopped) } ?? false
    return ItemVersion(revision: String(revision), stoppedRuns: isStopped ? ["run-of-\(id)"] : [])
  }
  private func atWork(_ stage: String, _ phase: ItemFacts.Phase, since: Double) -> ItemFacts {
    ItemFacts(
      state: .known(.running), lastChange: ago(minutes: since), stage: stage,
      tasks: [.init(state: "running", phase: .known(phase))])
  }

  var open: [ItemRecord] {
    [
      item(42, "Show the opening hours on the map", started: 95, atWork("ship", .completed, since: 12)),
      item(
        41, "Ask for a second factor before a library's address is changed", started: 180,
        atWork("ship", .completed, since: 34)),
      item(40, "Search by postcode", started: 26, atWork("implement", .inTurn, since: 21)),
      item(39, "Describe every picture for people who can't see it", started: 71, atWork("review", .inTurn, since: 4)),
      item(
        38,
        "Keep the filter, the place on the map and the chosen language when somebody goes back from the page of a library to the list, also after the app was closed, and say so when a filter hides all libraries nearby",
        started: 140,
        ItemFacts(
          state: .known(.running), lastChange: ago(minutes: 18), stage: "ship",
          waitUntil: start.addingTimeInterval(42 * 60), waitsFor: .init(.known(.checks), reason: "ci_failed:unit:map"),
          pullRequest: pull(118))),
      item(
        37, "Load the map tiles once", started: 160,
        ItemFacts(
          state: .known(.running), lastChange: ago(minutes: 7), stage: "ship",
          waitUntil: start.addingTimeInterval(95 * 60), waitsFor: .init(.known(.checks)), pullRequest: pull(117))),
      item(36, nil, started: 44, atWork("implement", .awaitingInput, since: 15)),
      item(35, "Sort libraries by distance", started: 300, atWork("validate", .stopped, since: 55)),
      item(
        34, "Give the import its own log", started: 9, ItemFacts(state: .known(.ready), lastChange: ago(minutes: 9))),
      item(
        33, "Print a library's page on one sheet", started: 3,
        ItemFacts(
          state: .known(.running), lastChange: ago(minutes: 3), stage: "implement", waitsFor: .init(.known(.runSlot)))),
      item(32, "Read the calendar of each library", started: 200, atWork("implement", .unknown, since: 130)),
    ]
  }
  var ended: [ItemRecord] {
    [
      item(
        31, "Round distances to 100 metres", started: 600,
        ItemFacts(
          state: .known(.delivered), lastChange: ago(minutes: 250), stage: "ship",
          pullRequest: pull(115, merged: "9d1f0c7be24a5a3f60c8d2e1b7a4968035fce812"))),
      item(
        30, "Use the new address service", started: 1_500,
        ItemFacts(
          state: .known(.failed), lastChange: ago(minutes: 1_300), stage: "ship", endReason: "base_moved",
          pullRequest: pull(114))),
      item(
        29, "Colour the map by season", started: 3_100,
        ItemFacts(state: .known(.cancelled), lastChange: ago(minutes: 3_000), endReason: "owner_cancelled")),
      item(
        28, "List libraries without a lift", started: 4_600,
        ItemFacts(state: .known(.closed), lastChange: ago(minutes: 4_400), pullRequest: pull(112, merged: "51aa7e90"))),
    ]
  }

  /// The critical one comes first.
  static let critical: ApprovalID = "approval-41"
  static let harmless: ApprovalID = "approval-42"
  /// Also for a request that follows the first one.
  static func isCritical(_ id: ApprovalID) -> Bool { id.rawValue.hasPrefix(critical.rawValue) }

  static let base = "51aa7e90c8d2e1b7a4968035fce8129d1f0c7be2"
  static let criticalCommit = "7be24a5a3f60c8d2e1b7a4968035fce8129d1f0c"
  static let harmlessCommit = "3f60c8d2e1b7a4968035fce8129d1f0c7be24a5a"

  func card(_ id: ApprovalID, revision: Int = 1, change: ChangeAnswer? = nil) -> ApprovalCard {
    let isCritical = Self.isCritical(id)
    let commit = isCritical ? Self.criticalCommit : Self.harmlessCommit
    let number = isCritical ? 119 : 120
    let bytes = isCritical ? Diffs.secondFactor : Diffs.openingHours
    let shown = change ?? .shown(Diffs.change(bytes, commit: commit))
    let (files, digest) =
      if case .shown(let change) = shown { (change.fileCount, change.digest) } else { (3, Diffs.digest(bytes)) }
    let title = isCritical ? "Ask for a second factor before a change of address" : "Show the opening hours on the map"
    var would = [
      "push a change and merge it. First what the change says about itself, then what would be done.",
      "Pull request title: \"\(title)\"",
      "Commits: 1, published with these messages:",
      "  \(commit.prefix(12)) \"\(title)\"",
      "Files changed: \(files)",
      "Do these steps, each at most once:",
      "1. Push commit \(commit) to the branch \"work/\(number)\" of example/library-map.",
      "2. Open a pull request into \"main\".",
      "3. Merge it into \"main\" at \(Self.base) (method: squash).",
      "Checks before the merge: these must pass: \"unit\", \"map\". Every check that the target branch requires must be there.",
      "Checks now: passed.",
    ]
    if isCritical {
      would.insert("MAKE A CRITICAL CHANGE. Fixed rules say so:", at: 0)
      would.insert("  It changes how somebody signs in.", at: 1)
      would.append("The change adds a package that the project did not use before: \"totp-check\"")
    } else {
      would.append("No fixed rule calls this change critical. That doesn't say that it is harmless.")
    }
    let hit = Critical.Hit(
      rule: "sign_in", reason: "It changes how somebody signs in.", subjects: ["src/account/second-factor.ts"],
      subjectCount: 1)
    return ApprovalCard(
      id: id, digest: Self.digest(id, revision: revision), title: title, end: nil, isDecidable: true,
      critical: isCritical ? .critical([hit]) : .notCritical, would: would.joined(separator: "\n"), isUntrusted: true,
      steps: [
        .init(id: "push", action: ApprovalCard.Step.words("git_push"), target: "code-host example/library-map:refs/heads/work/\(number)",
          revision: nil, commit: commit, conditions: []),
        .init(
          id: "open", action: ApprovalCard.Step.words("open_pr"), target: "code-host example/library-map:work/\(number)->main", revision: commit,
          commit: commit, conditions: []),
        .init(
          id: "merge", action: ApprovalCard.Step.words("merge"), target: "code-host example/library-map:work/\(number)->main", revision: Self.base,
          commit: commit, conditions: [
            "\(ApprovalCard.Step.words("base_precondition")), base: \(Self.base)",
            "\(ApprovalCard.Step.words("ci_green")), head: \(commit)",
          ]),
      ],
      evidence: [
        .init(name: "diff: change", digest: digest),
        .init(name: "critical_mark: mark-\(number)", digest: "sha256:\(String(repeating: "0c", count: 32))"),
      ],
      change: shown)
  }

  static func digest(_ id: ApprovalID, revision: Int) -> Digest {
    let part = isCritical(id) ? "4\(revision % 10)" : "7\(revision % 10)"
    return Digest("sha256:\(String(repeating: part, count: 32))")
  }

  func summary(_ card: ApprovalCard, askedAt: Date? = nil) -> ApprovalSummary {
    let isCritical = Self.isCritical(card.id)
    return ApprovalSummary(
      id: card.id, item: isCritical ? "item-41" : "item-42", title: card.title,
      askedAt: askedAt ?? ago(minutes: isCritical ? 34 : 12), critical: card.critical, digest: card.digest,
      isDecidable: card.isDecidable)
  }

  func detail(of item: ItemID) -> ItemDetail {
    let subject = Review.Subject(run: "run-7", commit: item == "item-42" ? Self.harmlessCommit : Self.criticalCommit)
    let review: Review =
      switch item {
      case "item-41":
        .answered(
          subject,
          .init(
            verdict: .known(.askOwner), summary: "The new check stands before the change of address, as the ticket asks.",
            reasons: [
              .init(
                code: "weak_test", text: "No test tries a code that was used before.",
                paths: ["src/account/second-factor.test.ts"])
            ],
            lookedAt: ["The check of the code", "Where the page asks for it"],
            change: Diffs.digest(Diffs.secondFactor)))
      case "item-42":
        .answered(
          subject,
          .init(verdict: .known(.approve), summary: "Small and tested.", reasons: [], lookedAt: ["All three files"],
            change: Diffs.digest(Diffs.openingHours)))
      case "item-39": .underWay(subject)
      case "item-37": .unanswered(subject)
      default: .none
      }
    let usage: Usage? =
      switch item {
      case "item-32": nil
      case "item-33", "item-34": Usage(agentTime: nil, tokens: nil, turns: 0, turnsWithoutTokens: 0)
      case "item-40": Usage(agentTime: .seconds(1_240), tokens: nil, turns: 1, turnsWithoutTokens: 1)
      default:
        Usage(
          agentTime: .seconds(2_710), tokens: .init(newInput: 184_220, cachedInput: 2_904_118, output: 41_007),
          turns: 6, turnsWithoutTokens: 1)
      }
    return ItemDetail(review: review, usage: usage)
  }

  /// The queue has the title only, and the ticket says more.
  func text(of ticket: TicketQueue.Ticket, isNew: Bool) -> TicketText {
    let description = [
      "Whoever looks for a library should see this before they set out.", "",
      isNew ? "Show it on the map, in the list and on the page of the library." : "Show it on the map and in the list.",
      "Take the text from the calendar of the library. If there is none, show nothing.",
    ]
    return TicketText(
      title: ticket.title, description: description.joined(separator: "\n"),
      comments: ["The calendar can be empty."] + (isNew ? ["The page of the library matters most."] : []),
      revision: "sha256:\(String(repeating: isNew ? "2b" : "1a", count: 32))")
  }

  var queue: TicketQueue {
    func ticket(
      _ number: Int, _ title: String, _ priority: TicketQueue.Ticket.Priority, days: Double, started: Bool = false,
      after: [(Int, TicketQueue.Ticket.Dependency.State)] = []
    ) -> TicketQueue.Ticket {
      let dependsOn = after.map { TicketQueue.Ticket.Dependency(key: "LIB-\($0)", state: .known($1)) }
      return .init(
        key: TicketKey("LIB-\(number)"), title: title, url: URL(string: "https://example.com/tickets/LIB-\(number)"),
        isStarted: started, priority: .known(priority), createdAt: ago(minutes: days * 1_440),
        isReady: !dependsOn.contains(where: \.holdsUp), dependsOn: dependsOn)
    }
    return TicketQueue(
      answer: .init(
        at: ago(minutes: 6),
        tickets: [
          ticket(40, "Search by postcode", .urgent, days: 3, started: true),
          ticket(51, "Warn when a library is closed for repairs", .urgent, days: 2),
          ticket(48, "Show the postcode in the list", .high, days: 9, after: [(40, .open)]),
          ticket(52, "Offer the map in three languages", .high, days: 1, after: [(28, .closed)]),
          ticket(45, "Colour the list like the map", .medium, days: 20, after: [(29, .cancelled)]),
          ticket(47, "Tell apart two libraries of the same name", .medium, days: 12, after: [(28, .closed), (12, .unknown)]),
          ticket(44, "Remove the old import", .none, days: 31),
        ],
        isComplete: true),
      failure: nil, isAsking: false, canRefreshFrom: nil)
  }

  /// Work of a big project, the newest first.
  var many: [ItemRecord] {
    let samples = open + ended
    return (0..<300).map { index in
      var record = samples[(index * 7) % samples.count]
      record.id = ItemID("item-\(1_300 - index)")
      record.ticket = TicketKey("LIB-\(1_300 - index)")
      record.title = record.title.map { "\($0), part \(300 - index)" }
      record.startedAt = ago(minutes: Double(index) * 11)
      return record
    }
  }
  var manyTickets: TicketQueue {
    let tickets = (0..<500).map { index in
      TicketQueue.Ticket(
        key: TicketKey("LIB-\(2_000 + index)"), title: "A thing to do, number \(index + 1)",
        url: URL(string: "https://example.com/tickets/LIB-\(2_000 + index)"), isStarted: false,
        priority: .known(TicketQueue.Ticket.Priority.allCases[index / 100]),
        createdAt: ago(minutes: Double(index % 100) * 600), isReady: index % 3 != 0,
        dependsOn: index % 3 == 0 ? [.init(key: TicketKey("LIB-\(2_001 + index)"), state: .known(.open))] : [])
    }
    return TicketQueue(
      answer: .init(at: ago(minutes: 2), tickets: tickets, isComplete: false), failure: nil, isAsking: false,
      canRefreshFrom: nil)
  }
}
#endif
