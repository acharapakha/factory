import SwiftUI

/// Which parts of a text have been on the screen, measured from its top. A part that was jumped over stays unseen.
struct FactorySeenParts: Equatable {
    /// The empty lines at an edge of the text can be cut by the edge of a page.
    private static let slack: CGFloat = 1
    private var size: CGSize = .zero
    private var type: DynamicTypeSize?
    /// In order and apart from each other.
    private var parts: [ClosedRange<CGFloat>] = []

    /// Nil when all of it was seen.
    private(set) var firstUnseen: CGFloat? = 0

    /// `visible` is what of the text is on the screen now. It can go over its ends, and is nil when nothing is.
    mutating func show(_ visible: ClosedRange<CGFloat>?, of size: CGSize, type: DynamicTypeSize) {
        let height = size.height
        guard height > 0, firstUnseen != nil else { return }
        // At another width or text size the lines stand elsewhere, so nothing is known about them, even at the same height.
        if size.width != self.size.width || abs(height - self.size.height) > Self.slack || type != self.type {
            (self.size, self.type, parts) = (size, type, [])
        }
        if let visible, visible.upperBound > 0, visible.lowerBound < height {
            var new = max(0, visible.lowerBound)...min(height, visible.upperBound)
            var apart: [ClosedRange<CGFloat>] = []
            for part in parts {
                if part.upperBound + Self.slack < new.lowerBound || new.upperBound + Self.slack < part.lowerBound {
                    apart.append(part)
                } else {
                    new = min(part.lowerBound, new.lowerBound)...max(part.upperBound, new.upperBound)
                }
            }
            parts = (apart + [new]).sorted { $0.lowerBound < $1.lowerBound }
        }
        guard let first = parts.first, first.lowerBound <= Self.slack else { return firstUnseen = 0 }
        firstUnseen = first.upperBound + Self.slack >= height ? nil : first.upperBound
    }
}

/// Follows whether all of a text was on the screen, for a button that must not work before. Where the text needs no
/// scrolling, that is so at once. `next` is for a "Read on" button, with which a keyboard and VoiceOver get to the end.
@MainActor @Observable
public final class FactoryReading {
    nonisolated static let place = "factory-reading"
    public private(set) var isWhole = false
    @ObservationIgnored private var seen = FactorySeenParts()
    @ObservationIgnored private var height: CGFloat = 0
    @ObservationIgnored private var page: CGFloat = 0
    public init() {}

    fileprivate struct Sight: Equatable {
        let size: CGSize
        let type: DynamicTypeSize
        /// The page on which it scrolls, from the text's own top. Nil when it doesn't scroll.
        let top, bottom: CGFloat?
    }
    fileprivate func look(_ sight: Sight) {
        height = sight.size.height
        let top = sight.top ?? 0, bottom = sight.bottom ?? sight.size.height
        page = max(0, bottom - top)
        seen.show(bottom > top ? top...bottom : nil, of: sight.size, type: sight.type)
        if seen.firstUnseen == nil, !isWhole { isWhole = true }
    }
    /// Shows the first part that nobody has seen yet, with a little of what stands before it.
    public func readOn(_ scroll: ScrollViewProxy) {
        guard let unseen = seen.firstUnseen else { return }
        let hidden = height - page
        let top = max(0, unseen - min(24, page / 4))
        // This point of the text comes to lie on the same point of the page.
        scroll.scrollTo(Self.place, anchor: hidden > 0 ? UnitPoint(x: 0, y: min(1, top / hidden)) : .center)
    }
}

extension View {
    /// Marks the text that `reading` follows. There can be one in a scroll view.
    public func factoryRead(_ reading: FactoryReading) -> some View {
        modifier(ReadingLayout(reading: reading))
    }
}

private struct ReadingLayout: ViewModifier {
    @Environment(\.dynamicTypeSize) private var type
    let reading: FactoryReading

    func body(content: Content) -> some View {
        let type = type
        return content.id(FactoryReading.place)
            .onGeometryChange(for: FactoryReading.Sight.self) { proxy in
                let page = proxy.bounds(of: .scrollView)
                return .init(size: proxy.size, type: type, top: page?.minY, bottom: page?.maxY)
            } action: {
                reading.look($0)
            }
    }
}
