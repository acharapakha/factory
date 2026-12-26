import FactoryBoard
import Foundation
import Testing

private struct SharedCasesFile: Decodable {
    let cases: [SharedCase]
}

private struct SharedCase: Decodable {
    let name: String
    let source: String
    let current: Bool
    let active: [String]
    let tickets: [SharedTicket]
    let expected: ExpectedQueue
}

private struct SharedTicket: Decodable {
    let key: String
    let title: String
    let url: String
    let state: String
    let priority: BoardPriority
    let createdAt: String
    let dependsOn: [BoardDependency]
}

private struct ExpectedQueue: Decodable {
    let orderedKeys: [String]
    let inProgress: Int
    let ready: [ExpectedReady]
    let waiting: [ExpectedWaiting]
}

private struct ExpectedReady: Decodable {
    let key: String
    let state: BoardQueueState
    let url: String?
    let done: Int
    let holdsUp: [String]
}

private struct ExpectedWaiting: Decodable {
    let key: String
    let state: BoardQueueState
    let url: String?
    let done: Int
    let circle: [String]
    let holdsUp: [String]
    let blockers: [ExpectedBlocker]
}

private struct ExpectedBlocker: Decodable {
    let key: String
    let shown: Bool
    let state: BoardBlockerState
    let says: String
}

/// Why: the native Apple board and the web board read the exact same `board-cases.json` fixture
/// so priority/age ordering, readiness, blockers, circles, unknown/cancelled deps, and stale
/// readings can never drift apart.
@Suite("Shared Board Agreement")
struct BoardAgreementTests {
    @Test func swiftQueueEngineAgreesWithSharedCases() throws {
        let url = try #require(
            Bundle.module.url(forResource: "board-cases", withExtension: "json", subdirectory: "Fixtures")
        )
        let data = try Data(contentsOf: url)
        let file = try JSONDecoder().decode(SharedCasesFile.self, from: data)
        #expect(file.cases.count >= 5)

        let iso = ISO8601DateFormatter()

        for sharedCase in file.cases {
            let inputs: [BoardTicketInput] = try sharedCase.tickets.map { raw in
                let created = try #require(iso.date(from: raw.createdAt), "Invalid date \(raw.createdAt)")
                let trackerState: BoardTicketTrackerState = raw.state == "started" ? .started : .unstarted
                return BoardTicketInput(
                    key: raw.key,
                    projectId: "shared",
                    title: raw.title,
                    url: raw.url,
                    trackerState: trackerState,
                    priority: raw.priority,
                    createdAt: created,
                    dependsOn: raw.dependsOn
                )
            }

            let sorted = BoardEngine.sortTickets(inputs)
            #expect(
                sorted.map(\.key) == sharedCase.expected.orderedKeys,
                "\(sharedCase.name): priority then age order"
            )

            let view = BoardEngine.queueView(
                tickets: inputs,
                sourceKind: sharedCase.source,
                activeKeys: Set(sharedCase.active),
                current: sharedCase.current,
                sort: true
            )

            #expect(view.inProgress == sharedCase.expected.inProgress, "\(sharedCase.name): inProgress")

            #expect(view.ready.count == sharedCase.expected.ready.count, "\(sharedCase.name): ready count")
            for (actual, exp) in zip(view.ready, sharedCase.expected.ready) {
                #expect(actual.key == exp.key, "\(sharedCase.name): ready key")
                #expect(actual.state == exp.state, "\(sharedCase.name): ready state for \(exp.key)")
                #expect(actual.url == exp.url, "\(sharedCase.name): ready url for \(exp.key)")
                #expect(actual.done == exp.done, "\(sharedCase.name): ready done for \(exp.key)")
                #expect(actual.holdsUp == exp.holdsUp, "\(sharedCase.name): ready holdsUp for \(exp.key)")
            }

            #expect(view.waiting.count == sharedCase.expected.waiting.count, "\(sharedCase.name): waiting count")
            for (actual, exp) in zip(view.waiting, sharedCase.expected.waiting) {
                #expect(actual.key == exp.key, "\(sharedCase.name): waiting key")
                #expect(actual.state == exp.state, "\(sharedCase.name): waiting state for \(exp.key)")
                #expect(actual.url == exp.url, "\(sharedCase.name): waiting url for \(exp.key)")
                #expect(actual.done == exp.done, "\(sharedCase.name): waiting done for \(exp.key)")
                #expect(actual.circle == exp.circle, "\(sharedCase.name): circle for \(exp.key)")
                #expect(actual.holdsUp == exp.holdsUp, "\(sharedCase.name): holdsUp for \(exp.key)")
                #expect(actual.blockers.count == exp.blockers.count, "\(sharedCase.name): blocker count for \(exp.key)")
                for (bActual, bExp) in zip(actual.blockers, exp.blockers) {
                    #expect(bActual.key == bExp.key)
                    #expect(bActual.shown == bExp.shown)
                    #expect(bActual.state == bExp.state)
                    #expect(bActual.says == bExp.says)
                }
            }
        }
    }
}
