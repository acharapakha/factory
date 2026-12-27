import FactoryModel
import Foundation

/// A question to the factory and the form of its answer.
struct Read<Answer: Decodable & Sendable>: Sendable {
  let path: String
  let query: [(String, String?)]
}

/// One part of a path. An ID can hold signs that would end it.
func segment(_ text: String) -> String {
  text.addingPercentEncoding(withAllowedCharacters: .alphanumerics.intersection(.init(charactersIn: "\0"..."\u{7f}")).union(.init(charactersIn: "-._~"))) ?? ""
}

private struct AnyKey: CodingKey {
  let stringValue: String
  init(stringValue: String) { self.stringValue = stringValue }
  var intValue: Int? { nil }
  init?(intValue: Int) { nil }
}
extension Decoder {
  /// The word that says which form an answer has.
  func variant(_ key: String) throws -> String {
    try container(keyedBy: AnyKey.self).decode(String.self, forKey: AnyKey(stringValue: key))
  }
}
