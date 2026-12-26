import Foundation
import Testing

@testable import FactoryModel

private let start = Date(timeIntervalSince1970: 1_900_000_000)

/// Why: an old answer that looks new lets the owner decide about something that is no longer so.
@Test func anAnswerBecomesOldAndIsKept() {
  var state = ScreenState<Int>.loading
  state.apply(.answered(1, at: start))
  state.apply(.clock(start + 60))
  #expect(state == .fresh(1, readAt: start))
  state.apply(.clock(start + 61))
  #expect(state == .stale(1, readAt: start, problem: nil))
  state.apply(.problem(.offline))
  #expect(state == .stale(1, readAt: start, problem: .offline))
  state.apply(.answered(2, at: start + 70))
  #expect(state.isFresh)
  state.apply(.problem(.signedOut))
  #expect(state == .failed(.signedOut))
  state.apply(.retry)
  #expect(state == .loading)
}

/// Why: two sends of one decision, or a new one while nobody knows about the first, could do something twice.
@Test func aCommandIsNeverSentTwiceByMistake() {
  let (first, second) = (FactoryCommand(.resume("item-1")), FactoryCommand(.resume("item-1")))
  var state = CommandState.ready
  func took(_ event: CommandState.Event) -> Bool { state.apply(event) }
  #expect(took(.send(first)))
  #expect(!took(.send(second)))
  #expect(took(.noAnswer))
  #expect(!took(.send(second)))
  #expect(!took(.dismiss))
  #expect(took(.sendAgain))
  #expect(state == .sending(first))
  #expect(took(.answered(.accepted)))
  #expect(!took(.sendAgain))
  #expect(took(.answered(.done)))
  #expect(state == .done(first))
}

@Test func aChangeIsReadIntoFiles() {
  let text = """
    diff --git a/a b.txt b/a b.txt
    --- a/a b.txt
    +++ b/a b.txt
    @@ -1,3 +1,3 @@ here
     same
    --- a line that looks like a header
    +++ another one
     same
    diff --git a/old.txt b/new.txt
    similarity index 90%
    @@ -1 +1 @@
    -x
    \\ No newline at end of file
    +y

    """
  let change = Change(commit: "c", digest: "d", bytes: Data(text.utf8))
  #expect(change.files.map(\.path) == ["a b.txt", "a/old.txt b/new.txt"])
  #expect(change.files.map(\.lines) == [0..<8, 8..<14])
  #expect(change.files.map(\.added) == [1, 1])
  #expect(change.removed == 2)
  #expect(change.lines[5].kind == .removed)
  #expect(change.lines[6].kind == .added)
}
