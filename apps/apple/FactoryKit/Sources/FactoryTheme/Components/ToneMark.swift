import SwiftUI

/// Geometric shape mark for a semantic tone. Uses six distinct native vector shapes instead of images,
/// so status is never conveyed by color alone and scales cleanly with Dynamic Type.
public struct FactoryToneMark: View {
    @Environment(\.factoryTheme) private var theme
    public let tone: FactoryTone
    public let accessibilityLabel: String?
    private let baseSize: CGFloat

    #if os(iOS)
    @ScaledMetric private var scaledSize: CGFloat
    #else
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    #endif

    public init(
        tone: FactoryTone,
        size: CGFloat = 10,
        accessibilityLabel: String? = nil
    ) {
        self.tone = tone
        self.accessibilityLabel = accessibilityLabel
        self.baseSize = size
        #if os(iOS)
        self._scaledSize = ScaledMetric(wrappedValue: size, relativeTo: .footnote)
        #endif
    }

    private var renderedSize: CGFloat {
        #if os(iOS)
        scaledSize
        #else
        (baseSize * dynamicTypeSize.factoryScaleFactor).rounded(.toNearestOrAwayFromZero)
        #endif
    }

    public var body: some View {
        let size = renderedSize
        let color = theme.mark(tone)
        let strokeWidth = max(1.5, (size * 0.18).rounded(.toNearestOrAwayFromZero))

        Group {
            switch tone {
            case .active:
                Circle()
                    .fill(color)
            case .attention:
                DiamondShape()
                    .fill(color)
            case .danger:
                OctagonShape()
                    .fill(color)
            case .success:
                CheckmarkShape()
                    .stroke(color, style: StrokeStyle(lineWidth: strokeWidth, lineCap: .round, lineJoin: .round))
            case .info:
                InfoMarkShape()
                    .fill(color)
            case .neutral:
                Circle()
                    .strokeBorder(color, lineWidth: strokeWidth)
            }
        }
        .frame(width: size, height: size)
        .modifier(ToneMarkAccessibility(label: accessibilityLabel))
    }
}

private struct ToneMarkAccessibility: ViewModifier {
    let label: String?

    func body(content: Content) -> some View {
        if let label {
            content
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(label)
                .accessibilityAddTraits(.isStaticText)
        } else {
            content.accessibilityHidden(true)
        }
    }
}

private struct DiamondShape: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.midX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        path.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.midY))
        path.closeSubpath()
        return path
    }
}

private struct OctagonShape: Shape {
    func path(in rect: CGRect) -> Path {
        let insetX = rect.width * 0.28
        let insetY = rect.height * 0.28
        var path = Path()
        path.move(to: CGPoint(x: rect.minX + insetX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX - insetX, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY + insetY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - insetY))
        path.addLine(to: CGPoint(x: rect.maxX - insetX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX + insetX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.maxY - insetY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + insetY))
        path.closeSubpath()
        return path
    }
}

private struct CheckmarkShape: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX + rect.width * 0.14, y: rect.minY + rect.height * 0.54))
        path.addLine(to: CGPoint(x: rect.minX + rect.width * 0.42, y: rect.minY + rect.height * 0.82))
        path.addLine(to: CGPoint(x: rect.minX + rect.width * 0.88, y: rect.minY + rect.height * 0.22))
        return path
    }
}

/// An "i" with a flag and a foot. Without them its dot and its stem look like a colon at the size of a chip.
private struct InfoMarkShape: Shape {
    func path(in rect: CGRect) -> Path {
        func part(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat) -> CGRect {
            CGRect(
                x: rect.minX + rect.width * x, y: rect.minY + rect.height * y,
                width: rect.width * width, height: rect.height * height
            )
        }
        var path = Path()
        path.addEllipse(in: part(0.37, 0, 0.26, 0.26))
        path.addRect(part(0.39, 0.38, 0.22, 0.62))
        path.addRect(part(0.21, 0.38, 0.18, 0.17))
        path.addRect(part(0.16, 0.83, 0.23, 0.17))
        path.addRect(part(0.61, 0.83, 0.23, 0.17))
        return path
    }
}
