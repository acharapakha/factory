import Foundation
import SwiftUI
import Testing
@testable import FactoryTheme
#if os(macOS)
import AppKit
#endif

@Suite("Theme, typography, and part behavior")
struct ThemeBehaviorTests {
    @Test func aRewrappedWarningMustBeReadInOneLayout() {
        var seen = FactorySeenParts()
        let narrow = CGSize(width: 200, height: 40), wide = CGSize(width: 240, height: 40)
        seen.show(0...20, of: narrow, type: .large)
        seen.show(20...40, of: wide, type: .large)
        #expect(seen.firstUnseen == 0)
        seen.show(0...20, of: wide, type: .xLarge)
        #expect(seen.firstUnseen == 20)
        seen.show(20...40, of: wide, type: .xLarge)
        #expect(seen.firstUnseen == nil)
    }

    @Test("Default theme is solarized-dark and paper is light")
    @MainActor
    func defaultAndToggleTheme() {
        #expect(FactoryTheme.default.id == .solarizedDark)
        #expect(FactoryThemeID.solarizedDark.rawValue == "solarized-dark")
        #expect(FactoryThemeID.paper.rawValue == "paper")
        #expect(FactoryThemeID.solarizedDark.displayName == "Solarized Dark")
        #expect(FactoryThemeID.paper.displayName == "Paper")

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

    @Test("Whole-diff classifier keeps file headers out of code changes and classifies binary notices")
    func wholeDiffClassification() {
        let lines = [
            "diff --git a/run.sh b/run.sh",
            "--- a/run.sh",
            "+++ b/run.sh",
            "@@ -1,2 +1,3 @@",
            " echo ok",
            "-exit 0",
            "+echo done",
            "BINARY FILE: logo.png",
            "diff --git a/logo.png b/logo.png",
            "index 1..2 100644",
            "GIT binary patch",
            "diff --git a/a.ts b/a.ts",
            "--- a/a.ts",
            "+++ b/a.ts",
            "@@ -1 +1 @@",
            "-GIT binary patch",
            "+shown",
            "!Truncated",
        ]

        let diff = FactoryDiff.read(lines)
        #expect(diff.files == ["run.sh", "logo.png", "a.ts"])
        #expect(diff.rows.count == lines.count)

        #expect(diff.rows[0].fileIndex == 1)
        #expect(diff.rows[0].kind == .context)
        #expect(diff.rows[1].kind == .context && diff.rows[1].content == "--- a/run.sh")
        #expect(diff.rows[2].kind == .context && diff.rows[2].content == "+++ b/run.sh")
        #expect(diff.rows[3].kind == .hunk && diff.rows[3].content == "@@ -1,2 +1,3 @@")
        #expect(diff.rows[4].kind == .context && diff.rows[4].content == "echo ok")
        #expect(diff.rows[5].kind == .removed && diff.rows[5].content == "exit 0")
        #expect(diff.rows[6].kind == .added && diff.rows[6].content == "echo done")
        #expect(diff.rows[7].kind == .notice && diff.rows[7].content == "BINARY FILE: logo.png")
        #expect(diff.rows[8].fileIndex == 2 && diff.rows[8].kind == .context)
        #expect(diff.rows[10].kind == .context && diff.rows[10].content == "GIT binary patch")
        #expect(diff.rows[11].fileIndex == 3)
        #expect(diff.rows[12].kind == .context && diff.rows[12].content == "--- a/a.ts")
        #expect(diff.rows[13].kind == .context && diff.rows[13].content == "+++ b/a.ts")
        #expect(diff.rows[14].kind == .hunk)
        #expect(diff.rows[15].kind == .removed && diff.rows[15].content == "GIT binary patch")
        #expect(diff.rows[16].kind == .added && diff.rows[16].content == "shown")
        #expect(diff.rows[17].kind == .notice && diff.rows[17].content == "Truncated")
    }

    @Test("Diff line VoiceOver labels include available old and new line numbers")
    @MainActor
    func diffLineAccessibilityLabels() {
        let same = FactoryDiffLine(kind: .context, content: "let x = 1", oldLineNumber: 12, newLineNumber: 12)
        #expect(same.accessibilityLabelText == "Line 12, Unchanged: let x = 1")

        let shifted = FactoryDiffLine(kind: .context, content: "return x", oldLineNumber: 12, newLineNumber: 15)
        #expect(shifted.accessibilityLabelText == "Old line 12, new line 15, Unchanged: return x")

        let removed = FactoryDiffLine(rawLine: "-old()", oldLineNumber: 13)
        #expect(removed.kind == .removed)
        #expect(removed.accessibilityLabelText == "Old line 13, Removed: old()")

        let added = FactoryDiffLine(rawLine: "+new()", newLineNumber: 14)
        #expect(added.kind == .added)
        #expect(added.accessibilityLabelText == "New line 14, Added: new()")

        let hunk = FactoryDiffLine(kind: .hunk, content: "@@ -12,2 +12,2 @@")
        #expect(hunk.accessibilityLabelText == "Section: @@ -12,2 +12,2 @@")
    }

    @Test("Toned cards and key-value rows convey tone for VoiceOver rather than color alone")
    @MainActor
    func toneAccessibilityNeverColorAlone() {
        let labels = Set(FactoryTone.allCases.map(\.accessibilityLabel))
        #expect(labels.count == FactoryTone.allCases.count)

        let plainCard = FactoryCard { Text("Plain") }
        #expect(plainCard.resolvedToneAccessibilityLabel == nil)
        #expect(FactoryCard(tone: .danger, toneLabel: "") { Text("Stuck") }.resolvedToneAccessibilityLabel == nil)

        let dangerCard = FactoryCard(tone: .danger) { Text("3 checks") }
        let successCard = FactoryCard(tone: .success) { Text("3 checks") }
        #expect(dangerCard.resolvedToneAccessibilityLabel == "Alert")
        #expect(successCard.resolvedToneAccessibilityLabel == "Success")
        #expect(dangerCard.resolvedToneAccessibilityLabel != successCard.resolvedToneAccessibilityLabel)

        let dangerRow = FactoryKeyValueRow("Checks", value: "2", tone: .danger)
        let successRow = FactoryKeyValueRow("Checks", value: "2", tone: .success)
        #expect(dangerRow.accessibilityValueText == "Alert, 2")
        #expect(successRow.accessibilityValueText == "Success, 2")
        #expect(dangerRow.accessibilityValueText != successRow.accessibilityValueText)

        let nonDuplicate = FactoryKeyValueRow("State", value: "Success", tone: .success)
        #expect(nonDuplicate.accessibilityValueText == "Success")
    }
}

#if os(macOS)
@Suite("Hosted SwiftUI view behavior", .serialized)
@MainActor
struct HostedViewTests {
    @Test("FactoryThemeRoot preserves child @State when text size override and theme change")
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
        window.isReleasedWhenClosed = false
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

    @Test("Diff line moves line numbers above code at accessibility5")
    func diffLineStacksNumbersAtAccessibility5() {
        let withoutNumbers = NSHostingView(
            rootView: FactoryDiffLine(kind: .added, content: "let x = 1")
                .environment(\.dynamicTypeSize, .accessibility5)
        )
        let withNumbers = NSHostingView(
            rootView: FactoryDiffLine(kind: .added, content: "let x = 1", oldLineNumber: 12345, newLineNumber: 12346)
                .environment(\.dynamicTypeSize, .accessibility5)
        )
        withoutNumbers.layoutSubtreeIfNeeded()
        withNumbers.layoutSubtreeIfNeeded()

        #expect(
            withNumbers.fittingSize.height > withoutNumbers.fittingSize.height * 1.5,
            "Line numbers should stack above code at accessibility5 instead of sharing one row"
        )
    }
}
#endif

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
