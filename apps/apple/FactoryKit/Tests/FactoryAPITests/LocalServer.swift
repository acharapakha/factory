import Foundation
import Network
import Synchronization

/// A small HTTP server on this machine, for one test. It answers each path with a text and keeps what it was asked.
final class LocalServer: Sendable {
  struct Answer: Sendable {
    var status = 200
    var type = "application/json"
    var location: String?
    var body: Data
  }
  struct Question: Sendable {
    let target: String
    let head: String
  }
  let address: URL
  private let listener: NWListener
  private final class Asked: Sendable { let all = Mutex<[Question]>([]) }
  private let asked = Asked()

  var questions: [Question] { asked.all.withLock { $0 } }

  init(_ answer: @escaping @Sendable (String) -> Answer?) async throws {
    let parameters = NWParameters.tcp
    parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
    let listener = try NWListener(using: parameters)
    self.listener = listener
    let (ports, port) = AsyncStream.makeStream(of: UInt16.self)
    listener.stateUpdateHandler = { state in
      switch state {
      case .ready: port.yield(listener.port?.rawValue ?? 0)
      case .failed, .cancelled: port.finish()
      default: break
      }
    }
    listener.newConnectionHandler = { [asked] connection in
      connection.start(queue: .global())
      connection.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { data, _, _, _ in
        let head = String(decoding: data ?? Data(), as: UTF8.self)
        let target = head.split(separator: " ").dropFirst().first.map(String.init) ?? ""
        asked.all.withLock { $0.append(Question(target: target, head: head)) }
        let path = String(target.split(separator: "?").first ?? "")
        let answer = answer(path) ?? Answer(status: 503, type: "text/plain", body: Data())
        let location = answer.location.map { "Location: \($0)\r\n" } ?? ""
        let start =
          "HTTP/1.1 \(answer.status) Answer\r\nContent-Type: \(answer.type)\r\n\(location)Content-Length: \(answer.body.count)\r\nConnection: close\r\n\r\n"
        connection.send(
          content: Data(start.utf8) + answer.body, completion: .contentProcessed { _ in connection.cancel() })
      }
    }
    listener.start(queue: .global())
    var found: UInt16 = 0
    for await each in ports {
      found = each
      break
    }
    address = URL(string: "http://127.0.0.1:\(found)")!
  }
  deinit { listener.cancel() }
  func stop() { listener.cancel() }
}
