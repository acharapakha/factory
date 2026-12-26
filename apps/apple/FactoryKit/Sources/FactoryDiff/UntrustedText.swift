import Foundation

/// Escaped text shared across display, search, copy, and VoiceOver.
public struct EscapedText: Sendable, Equatable, Hashable {
    public let text: String
    public let wasWrittenOut: Bool
    public let hadInvalidUTF8: Bool
    public init(text: String, wasWrittenOut: Bool, hadInvalidUTF8: Bool = false) {
        self.text = text; self.wasWrittenOut = wasWrittenOut; self.hadInvalidUTF8 = hadInvalidUTF8
    }
}

/// Escapes untrusted bytes with the exact rules and marks of `apps/cli/src/change-text.ts`.
public enum UntrustedText {
    public static let defaultMaxDisplayScalars = 4_096

    public static func escape(_ string: String) -> EscapedText { var c = string; return c.withUTF8 { escape($0) } }
    public static func escape(_ bytes: ArraySlice<UInt8>) -> EscapedText { bytes.withUnsafeBufferPointer { escape($0) } }

    public static func escape(_ bytes: UnsafeBufferPointer<UInt8>) -> EscapedText {
        if bytes.isEmpty { return EscapedText(text: "", wasWrittenOut: false) }
        if bytes.allSatisfy({ $0 >= 0x20 && $0 <= 0x7E }) {
            return EscapedText(text: String(decoding: bytes, as: UTF8.self), wasWrittenOut: false)
        }
        if let decoded = String(validating: bytes, as: UTF8.self) {
            guard decoded.unicodeScalars.contains(where: isUnseen) else { return EscapedText(text: decoded, wasWrittenOut: false) }
            var out = "!"; out.reserveCapacity(decoded.utf8.count + 16)
            for s in decoded.unicodeScalars {
                switch s.value {
                case 0x5C: out += "\\\\"
                case 0x09: out += "\\t"
                case 0x0D: out += "\\r"
                default: if isUnseen(s) { out += "\\u{\(String(s.value, radix: 16))}" } else { out.unicodeScalars.append(s) }
                }
            }
            return EscapedText(text: out, wasWrittenOut: true)
        }
        var out = "!"; out.reserveCapacity(bytes.count * 2 + 1)
        for b in bytes {
            switch b {
            case 0x5C: out += "\\\\"
            case 0x09: out += "\\t"
            case 0x0D: out += "\\r"
            case 0x00..<0x20, 0x7F: out += "\\u{\(String(b, radix: 16))}"
            case 0x80...0xFF: out += "\\x{\(String(b, radix: 16))}"
            default: out.unicodeScalars.append(Unicode.Scalar(b))
            }
        }
        return EscapedText(text: out, wasWrittenOut: true, hadInvalidUTF8: true)
    }

    @inline(__always)
    public static func isUnseen(_ scalar: Unicode.Scalar) -> Bool {
        let v = scalar.value
        if v < 0x20 || (v >= 0x7F && v <= 0x9F) || v == 0x2028 || v == 0x2029 { return true }
        if v < 0x7F { return false }
        let p = scalar.properties
        return p.generalCategory == .format || p.isDefaultIgnorableCodePoint
    }

    /// UTF-16 ranges of the leading `!` and escape tokens (`\\`, `\t`, `\r`, `\u{...}`, `\x{...}`) for styling.
    public static func markRanges(in escaped: String, wasWrittenOut: Bool) -> [Range<Int>] {
        guard wasWrittenOut, !escaped.isEmpty else { return [] }
        let u = Array(escaped.utf16); var ranges: [Range<Int>] = [], i = 0
        if u[0] == 0x21 { ranges.append(0..<1); i = 1 }
        while i < u.count {
            if u[i] == 0x5C, i + 1 < u.count {
                let n = u[i + 1]
                if n == 0x5C || n == 0x74 || n == 0x72 { ranges.append(i..<(i + 2)); i += 2; continue }
                if (n == 0x75 || n == 0x78), i + 2 < u.count, u[i + 2] == 0x7B {
                    var j = i + 3; while j < u.count && u[j] != 0x7D { j += 1 }
                    if j < u.count { ranges.append(i..<(j + 1)); i = j + 1; continue }
                }
            }
            i += 1
        }
        return ranges
    }

    /// Slices `escaped` to at most `maxDisplayScalars` scalars, returning visible prefix and omitted scalar count.
    public static func displaySlice(_ escaped: String, maxDisplayScalars: Int = defaultMaxDisplayScalars) -> (prefix: String, omittedScalars: Int) {
        guard escaped.utf8.count > maxDisplayScalars else { return (escaped, 0) }
        var count = 0
        for idx in escaped.unicodeScalars.indices {
            if count == maxDisplayScalars { return (String(escaped[..<idx]), escaped.unicodeScalars.distance(from: idx, to: escaped.unicodeScalars.endIndex)) }
            count += 1
        }
        return (escaped, 0)
    }
}
