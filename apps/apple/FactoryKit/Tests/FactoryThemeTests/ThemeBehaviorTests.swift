import Foundation
import SwiftUI
import Testing
import FactoryTheme
#if os(macOS)
import AppKit
#endif

@Suite("Theme, typography, and part behavior")
struct ThemeBehaviorTests {
    @Test("Default theme is solarized-dark and paper is light")
    @MainActor
    func defaultAndToggleTheme() {
        #expect(FactoryTheme.default.id == .solarizedDark)
        #expect(FactoryThemeID.solarizedDark.rawValue == "solarized-dark")
        #expect(FactoryThemeID.paper.rawValue == "paper")

        let appearance = FactoryAppearance()
        #expect(appearance.themeID == .solarizedDark)
        #expect(appearance.theme.colorScheme == .dark)

        appearance.toggleTheme()
        #expect(appearance.themeID == .paper)
        #expect(appearance.theme.colorScheme == .light)

        appearance.toggleTheme()
        #expect(appearance.themeID == .solarizedDark)
    }

    @Test("Theme ID parser accepts canonical IDs and aliases and rejects unknown names")
    func themeIDParsing() {
        #expect(FactoryThemeID.parse("solarized-dark") == .solarizedDark)
        #expect(FactoryThemeID.parse("solarizedDark") == .solarizedDark)
        #expect(FactoryThemeID.parse("dark") == .solarizedDark)
        #expect(FactoryThemeID.parse("paper") == .paper)
        #expect(FactoryThemeID.parse("light") == .paper)
        #expect(FactoryThemeID.parse("midnight") == nil)
    }

    @Test("Dynamic Type scaling grows monotonically up to accessibility5 for every type style")
    func dynamicTypeScaling() {
        let orderedSizes: [DynamicTypeSize] = [
            .xSmall,
            .small,
            .medium,
            .large,
            .xLarge,
            .xxLarge,
            .xxxLarge,
            .accessibility1,
            .accessibility2,
            .accessibility3,
            .accessibility4,
            .accessibility5,
        ]

        for style in FactoryTypeStyle.allCases {
            var previous: CGFloat = 0
            for size in orderedSizes {
                let pt = style.scaledPointSize(for: size)
                #expect(pt >= previous, "\(style) shrank at \(size)")
                #expect(style.lineSpacing(forPointSize: pt) >= 0)
                previous = pt
            }
            let defaultPt = style.scaledPointSize(for: .large)
            let maxPt = style.scaledPointSize(for: .accessibility5)
            #expect(maxPt >= defaultPt * 1.9, "\(style) did not scale near 2x at accessibility5")
        }
    }

    @Test("Diff line parser classifies added, removed, hunk, notice, and context lines")
    func diffLineParsing() {
        let added = FactoryDiffLine.parse(rawLine: "+let x = 1")
        #expect(added.kind == .added && added.content == "let x = 1")

        let removed = FactoryDiffLine.parse(rawLine: "-let x = 0")
        #expect(removed.kind == .removed && removed.content == "let x = 0")

        let hunk = FactoryDiffLine.parse(rawLine: "@@ -1,3 +1,4 @@")
        #expect(hunk.kind == .hunk && hunk.content == "@@ -1,3 +1,4 @@")

        let notice = FactoryDiffLine.parse(rawLine: "!BINARY FILE: icon.png")
        #expect(notice.kind == .notice && notice.content == "BINARY FILE: icon.png")

        let context = FactoryDiffLine.parse(rawLine: " return x")
        #expect(context.kind == .context && context.content == "return x")

        let empty = FactoryDiffLine.parse(rawLine: "")
        #expect(empty.kind == .context && empty.content == "")
    }

    #if os(macOS)
    @Test("FactoryThemeRoot preserves child @State when text size override and theme change")
    @MainActor
    func themeRootPreservesChildState() throws {
        let probe = StateProbe()
        let appearance = FactoryAppearance()
        let hostingView = NSHostingView(
            rootView: FactoryThemeRoot(appearance: appearance) {
                StatefulChild(probe: probe)
            }
        )
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 320, height: 120),
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        window.contentView = hostingView
        defer { window.close() }

        func flush() {
            hostingView.layoutSubtreeIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
            hostingView.layoutSubtreeIfNeeded()
        }

        flush()
        let initialID = try #require(probe.lastID)

        appearance.dynamicTypeSizeOverride = .accessibility5
        flush()
        #expect(probe.lastID == initialID, "Child @State reset when enabling text size override")

        appearance.toggleTheme()
        flush()
        #expect(probe.lastID == initialID, "Child @State reset when toggling theme")

        appearance.dynamicTypeSizeOverride = nil
        flush()
        #expect(probe.lastID == initialID, "Child @State reset when clearing text size override")
    }

    @Test("factoryFont modifier grows hosted text views from large to accessibility5")
    @MainActor
    func factoryFontScalesHostedView() {
        for style in FactoryTypeStyle.allCases {
            let standardHost = NSHostingView(
                rootView: Text("Factory status")
                    .factoryFont(style)
                    .environment(\.dynamicTypeSize, .large)
            )
            let ax5Host = NSHostingView(
                rootView: Text("Factory status")
                    .factoryFont(style)
                    .environment(\.dynamicTypeSize, .accessibility5)
            )
            standardHost.layoutSubtreeIfNeeded()
            ax5Host.layoutSubtreeIfNeeded()

            let standardSize = standardHost.fittingSize
            let ax5Size = ax5Host.fittingSize
            #expect(
                ax5Size.height >= standardSize.height * 1.7,
                "\(style) hosted height did not grow near 2x: \(standardSize.height) -> \(ax5Size.height)"
            )
            #expect(
                ax5Size.width >= standardSize.width * 1.7,
                "\(style) hosted width did not grow near 2x: \(standardSize.width) -> \(ax5Size.width)"
            )
        }
    }
    #endif
}

#if os(macOS)
@MainActor
private final class StateProbe {
    var lastID: UUID?
}

private struct StatefulChild: View {
    @State private var instanceID = UUID()
    let probe: StateProbe

    var body: some View {
        probe.lastID = instanceID
        return Text(instanceID.uuidString)
    }
}
#endif
