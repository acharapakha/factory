import Foundation

#if canImport(AppKit)
import AppKit
public typealias DiffPlatformColor = NSColor
public typealias DiffPlatformFont = NSFont
#elseif canImport(UIKit)
import UIKit
public typealias DiffPlatformColor = UIColor
public typealias DiffPlatformFont = UIFont
#endif

/// Small style value so host apps can inject colors and fonts without theme coupling.
public struct DiffStyle: @unchecked Sendable, Equatable {
    #if canImport(AppKit)
    public var codeFont: DiffPlatformFont = .monospacedSystemFont(ofSize: 12.5, weight: .regular)
    public var headerFont: DiffPlatformFont = .monospacedSystemFont(ofSize: 12.5, weight: .semibold)
    public var gutterFont: DiffPlatformFont = .monospacedDigitSystemFont(ofSize: 11.5, weight: .regular)
    public var background: DiffPlatformColor = .textBackgroundColor
    public var headerBackground: DiffPlatformColor = .controlBackgroundColor
    public var hunkBackground: DiffPlatformColor = NSColor.systemBlue.withAlphaComponent(0.08)
    public var text: DiffPlatformColor = .labelColor
    public var secondaryText: DiffPlatformColor = .secondaryLabelColor
    public var addedBackground: DiffPlatformColor = NSColor.systemGreen.withAlphaComponent(0.14)
    public var addedMarker: DiffPlatformColor = .systemGreen
    public var removedBackground: DiffPlatformColor = NSColor.systemRed.withAlphaComponent(0.14)
    public var removedMarker: DiffPlatformColor = .systemRed
    public var searchMatchBackground: DiffPlatformColor = NSColor.systemYellow.withAlphaComponent(0.32)
    public var currentSearchMatchBackground: DiffPlatformColor = NSColor.systemOrange.withAlphaComponent(0.55)
    public var markText: DiffPlatformColor = .systemOrange
    public var markBackground: DiffPlatformColor = NSColor.systemOrange.withAlphaComponent(0.16)
    public var fileHeaderHeight: CGFloat = 38
    public var hunkHeaderHeight: CGFloat = 26
    #elseif canImport(UIKit)
    public var codeFont: DiffPlatformFont = .monospacedSystemFont(ofSize: 13, weight: .regular)
    public var headerFont: DiffPlatformFont = .monospacedSystemFont(ofSize: 13, weight: .semibold)
    public var gutterFont: DiffPlatformFont = .monospacedDigitSystemFont(ofSize: 11.5, weight: .regular)
    public var background: DiffPlatformColor = .systemBackground
    public var headerBackground: DiffPlatformColor = .secondarySystemBackground
    public var hunkBackground: DiffPlatformColor = UIColor.systemBlue.withAlphaComponent(0.09)
    public var text: DiffPlatformColor = .label
    public var secondaryText: DiffPlatformColor = .secondaryLabel
    public var addedBackground: DiffPlatformColor = UIColor.systemGreen.withAlphaComponent(0.15)
    public var addedMarker: DiffPlatformColor = .systemGreen
    public var removedBackground: DiffPlatformColor = UIColor.systemRed.withAlphaComponent(0.15)
    public var removedMarker: DiffPlatformColor = .systemRed
    public var searchMatchBackground: DiffPlatformColor = UIColor.systemYellow.withAlphaComponent(0.35)
    public var currentSearchMatchBackground: DiffPlatformColor = UIColor.systemOrange.withAlphaComponent(0.55)
    public var markText: DiffPlatformColor = .systemOrange
    public var markBackground: DiffPlatformColor = UIColor.systemOrange.withAlphaComponent(0.18)
    public var fileHeaderHeight: CGFloat = 44
    public var hunkHeaderHeight: CGFloat = 28
    #endif
    public var usesDynamicType = true

    public init() {}
    public static var `default`: DiffStyle { DiffStyle() }

    public func scaled(by factor: CGFloat) -> DiffStyle {
        let clamped = min(max(factor, 0.75), 2.5)
        if abs(clamped - 1.0) < 0.01 { return self }
        var copy = self
        copy.codeFont = Self.resize(codeFont, by: clamped)
        copy.headerFont = Self.resize(headerFont, by: clamped)
        copy.gutterFont = Self.resize(gutterFont, by: clamped)
        copy.fileHeaderHeight = max(36, round(fileHeaderHeight * clamped))
        copy.hunkHeaderHeight = max(24, round(hunkHeaderHeight * clamped))
        return copy
    }

    #if canImport(UIKit)
    public func scaled(for traits: UITraitCollection) -> DiffStyle {
        guard usesDynamicType else { return self }
        var copy = self
        copy.codeFont = UIFontMetrics(forTextStyle: .body).scaledFont(for: codeFont, compatibleWith: traits)
        copy.headerFont = UIFontMetrics(forTextStyle: .subheadline).scaledFont(for: headerFont, compatibleWith: traits)
        copy.gutterFont = UIFontMetrics(forTextStyle: .caption1).scaledFont(for: gutterFont, compatibleWith: traits)
        let ratio = max(0.8, copy.codeFont.pointSize / max(1, codeFont.pointSize))
        copy.fileHeaderHeight = max(40, round(fileHeaderHeight * ratio))
        copy.hunkHeaderHeight = max(26, round(hunkHeaderHeight * ratio))
        return copy
    }
    #endif

    private static func resize(_ font: DiffPlatformFont, by scale: CGFloat) -> DiffPlatformFont {
        let size = max(9, round(font.pointSize * scale * 2) / 2)
        #if canImport(AppKit)
        return NSFont(descriptor: font.fontDescriptor, size: size) ?? .monospacedSystemFont(ofSize: size, weight: .regular)
        #elseif canImport(UIKit)
        return font.withSize(size)
        #endif
    }

    var fixedCodeRowHeight: CGFloat {
        #if canImport(AppKit)
        max(18, ceil(codeFont.ascender - codeFont.descender + codeFont.leading) + 4)
        #elseif canImport(UIKit)
        max(20, ceil(codeFont.lineHeight) + 6)
        #endif
    }

    func gutterWidth(forDigits digits: Int) -> CGFloat {
        let sample = String(repeating: "8", count: max(2, digits) * 2 + 4)
        return ceil((sample as NSString).size(withAttributes: [.font: gutterFont]).width) + 12
    }

    func measuredCodeWidth(for sample: String) -> CGFloat {
        sample.isEmpty ? 0 : ceil((sample as NSString).size(withAttributes: [.font: codeFont]).width) + 24
    }

    func lineBackground(for line: DiffLine) -> DiffPlatformColor {
        if line.isUnexpected { return markBackground }
        return switch line.kind { case .added: addedBackground; case .removed: removedBackground; case .context: background; case .meta: hunkBackground }
    }

    func attributedCode(for line: DiffLine, matches: [DiffSearchMatch], matchIndices: [Int], currentMatchIndex: Int?) -> NSAttributedString {
        let attr = NSMutableAttributedString(string: line.renderedText, attributes: [.font: codeFont, .foregroundColor: line.kind == .meta ? secondaryText : text])
        let total = attr.length
        if line.wasWrittenOut {
            let prefixLen = line.omittedScalarCount > 0 ? (line.displayedCodeText as NSString).length : total
            for r in UntrustedText.markRanges(in: line.displayedCodeText, wasWrittenOut: true) where r.upperBound <= prefixLen {
                attr.addAttributes([.foregroundColor: markText, .backgroundColor: markBackground], range: NSRange(location: r.lowerBound, length: r.count))
            }
        }
        if line.omittedScalarCount > 0 {
            let p = (line.displayedCodeText as NSString).length
            if p < total { attr.addAttributes([.foregroundColor: markText, .backgroundColor: markBackground], range: NSRange(location: p, length: total - p)) }
        }
        for idx in matchIndices where matches.indices.contains(idx) {
            let r = matches[idx].utf16Range, s = min(r.lowerBound, total), e = min(r.upperBound, total)
            if e > s { attr.addAttribute(.backgroundColor, value: idx == currentMatchIndex ? currentSearchMatchBackground : searchMatchBackground, range: NSRange(location: s, length: e - s)) }
        }
        return attr
    }

    func gutterText(for line: DiffLine, digits: Int) -> String {
        let w = max(2, digits)
        let o = line.oldLineNumber.map(String.init) ?? (line.isUnexpected && line.kind == .removed ? "?" : "")
        let n = line.newLineNumber.map(String.init) ?? (line.isUnexpected && line.kind == .added ? "?" : "")
        return "\(String(repeating: " ", count: max(0, w - o.count)))\(o) \(String(repeating: " ", count: max(0, w - n.count)))\(n) \(line.marker)"
    }
}
