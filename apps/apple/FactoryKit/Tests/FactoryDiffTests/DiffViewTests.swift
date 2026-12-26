import FactoryDiff
import Foundation
import XCTest

#if canImport(AppKit)
import AppKit
#elseif canImport(UIKit)
import UIKit
#endif

@MainActor
final class DiffViewTests: XCTestCase {
    private static let sampleA = "diff --git a/Alpha.swift b/Alpha.swift\nold mode 100644\nnew mode 100755\n--- a/Alpha.swift\n+++ b/Alpha.swift\n@@ -1,2 +1,3 @@\n let keep = 1\n-let old = \"guest\"\n+let next = \"admin\u{202E}\u{001B}[31m\"\n+let extra = \"needle_in_alpha\"\ndiff --git a/Beta.swift b/Beta.swift\n--- a/Beta.swift\n+++ b/Beta.swift\n@@ -1 +1 @@\n-let betaOld = 1\n+let betaNew = \"needle_in_beta\"\n"
    private static let sampleB = "diff --git a/Gamma.swift b/Gamma.swift\n--- a/Gamma.swift\n+++ b/Gamma.swift\n@@ -1 +1 @@\n-let gammaOld = 1\n+let gammaNew = 2\n"

    func testAsyncLoadSearchCancellationPartialAndSafeCopy() async {
        let longTail = String(repeating: "a", count: UntrustedText.defaultMaxDisplayScalars + 20) + "SECRET_TAIL"
        let raw = "diff --git a/Long.swift b/Long.swift\n--- a/Long.swift\n+++ b/Long.swift\n@@ -1,2 +1,2 @@\n-let before = 1\n+\(longTail)\n let tail = \"needle\"\n"
        let controller = DiffController()
        await controller.loadAndWait(data: Data(raw.utf8))
        XCTAssertFalse(controller.isLoading)
        XCTAssertEqual(controller.document.files.count, 1)

        // Ordinary copy excludes unseen tail and generated omission suffix; full copy includes full line.
        let truncated = controller.document.files[0].hunks[0].lines[1]
        XCTAssertGreaterThan(truncated.omittedScalarCount, 0)
        let displayed = controller.displayedCopyText(for: [truncated])
        XCTAssertFalse(displayed.contains("SECRET_TAIL"))
        XCTAssertFalse(displayed.contains("more chars"))
        XCTAssertTrue(controller.fullCopyText(for: [truncated]).contains("SECRET_TAIL"))

        // Search finds text past display cap, never matches omission suffix, marks partial results, and clears immediately.
        await controller.performSearch("SECRET_TAIL")
        XCTAssertEqual(controller.searchResult.matches.count, 1)
        XCTAssertFalse(controller.searchResult.isPartial)
        await controller.performSearch("more chars")
        XCTAssertTrue(controller.searchResult.matches.isEmpty)
        await controller.performSearch("a", maxMatches: 5)
        XCTAssertEqual(controller.searchResult.matches.count, 5)
        XCTAssertTrue(controller.searchResult.isPartial)
        controller.updateSearch("tail")
        XCTAssertTrue(controller.searchResult.matches.isEmpty)

        // Search across folded file unfolds it.
        await controller.loadAndWait(data: Data(Self.sampleA.utf8))
        controller.setFolded(true, fileID: 1)
        XCTAssertTrue(controller.isFolded(fileID: 1))
        await controller.performSearch("needle_in_beta")
        XCTAssertEqual(controller.searchResult.matches.count, 1)
        XCTAssertFalse(controller.isFolded(fileID: 1))
    }

    #if canImport(AppKit)
    private func hostMac(_ controller: DiffController, width: CGFloat = 600, height: CGFloat = 320) -> (NSWindow, MacDiffView) {
        let view = MacDiffView(controller: controller)
        view.frame = NSRect(x: 0, y: 0, width: width, height: height)
        let win = NSWindow(contentRect: view.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        win.contentView = view; win.layoutIfNeeded(); win.displayIfNeeded()
        return (win, view)
    }

    func testMacReplacementFoldingCopyAndVoiceOver() {
        let c1 = DiffController(document: DiffParser.parse(Self.sampleA))
        let (win, view) = hostMac(c1)
        withExtendedLifetime(win) {
            var copied: String?
            view.pasteboardWriter = { copied = $0 }
            XCTAssertTrue(view.tableView.floatsGroupRows)
            XCTAssertTrue(view.tableView(view.tableView, isGroupRow: 0))
            let initialRows = view.tableView.numberOfRows

            let hostileLabel = view.tableView.view(atColumn: 0, row: 4, makeIfNecessary: true)?.accessibilityLabel() ?? ""
            XCTAssertTrue(hostileLabel.contains("\\u{202e}") && hostileLabel.contains("\\u{1b}") && hostileLabel.contains("written out"))

            let hdrCell = view.tableView.view(atColumn: 0, row: 0, makeIfNecessary: true)
            XCTAssertEqual(hdrCell?.accessibilityRole(), .button)
            XCTAssertEqual(hdrCell?.accessibilityPerformPress(), true)
            XCTAssertTrue(c1.isFolded(fileID: 0))
            XCTAssertLessThan(view.tableView.numberOfRows, initialRows)
            c1.setFolded(false, fileID: 0); view.syncFromController()
            XCTAssertEqual(view.tableView.numberOfRows, initialRows)

            view.tableView.selectRowIndexes(IndexSet([2, 3]), byExtendingSelection: false)
            view.tableView.copy(nil)
            XCTAssertEqual(copied, "let keep = 1\nlet old = \"guest\"")

            // Replacing controller shows change B and copies B, never A.
            let c2 = DiffController(document: DiffParser.parse(Self.sampleB))
            view.sync(controller: c2, style: .default)
            XCTAssertEqual(view.tableView.numberOfRows, 4)
            copied = nil
            view.tableView.selectRowIndexes(IndexSet([3]), byExtendingSelection: false)
            view.tableView.copy(nil)
            XCTAssertEqual(copied, "let gammaNew = 2")
        }
    }

    func testMacEscapedWidthAndReadingPositionAfterWidthChange() {
        var lines = ["diff --git a/Wrap.swift b/Wrap.swift", "--- a/Wrap.swift", "+++ b/Wrap.swift", "@@ -1,0 +1,80 @@"]
        for i in 1...80 { lines.append("+\(String(repeating: "segment_\(i)_", count: 14))") }
        let controller = DiffController(document: DiffParser.parse(lines.joined(separator: "\n") + "\n"), wrapsLines: true)
        let (win, view) = hostMac(controller, width: 640, height: 240)
        withExtendedLifetime(win) {
            // Walk down so rows above the reading position have measured wrapped heights.
            for y in stride(from: CGFloat(0), through: 600, by: 120) {
                view.scrollView.contentView.scroll(to: NSPoint(x: 0, y: y))
                view.scrollView.reflectScrolledClipView(view.scrollView.contentView)
                win.displayIfNeeded()
            }
            let before = view.topVisibleRowID
            let range = view.tableView.rows(in: NSRect(x: 0, y: view.scrollView.contentView.bounds.origin.y + view.style.fileHeaderHeight + 1, width: 100, height: 4))
            let beforeRow = range.location
            let wideHeight = view.tableView.rect(ofRow: beforeRow).height
            XCTAssertNotNil(before)
            XCTAssertGreaterThan(beforeRow, 5)
            win.setContentSize(NSSize(width: 240, height: 240)); view.setFrameSize(NSSize(width: 240, height: 240))
            view.tableView.layoutSubtreeIfNeeded(); win.displayIfNeeded()
            XCTAssertEqual(view.topVisibleRowID, before)
            XCTAssertGreaterThan(view.tableView.rect(ofRow: beforeRow).height, wideHeight)
        }

        let tabs = "diff --git a/t.txt b/t.txt\n--- a/t.txt\n+++ b/t.txt\n@@ -0,0 +1,1 @@\n+\(String(repeating: "\t", count: 80))\n"
        let (win2, view2) = hostMac(DiffController(document: DiffParser.parse(tabs)), width: 240, height: 160)
        withExtendedLifetime(win2) { XCTAssertGreaterThan(view2.tableView.tableColumns[0].width, 700) }
    }
    #elseif canImport(UIKit)
    private func hostIOS(_ controller: DiffController, width: CGFloat = 390, height: CGFloat = 400, style: DiffStyle = .default) -> (UIView, IOSDiffView) {
        let host = UIView(frame: CGRect(x: 0, y: 0, width: width, height: height))
        let view = IOSDiffView(controller: controller, style: style)
        view.frame = host.bounds; host.addSubview(view); host.layoutIfNeeded()
        return (host, view)
    }

    func testIOSFoldingReplacementSelectionCopyDynamicTypeAndWidthAnchor() {
        var custom = DiffStyle(); custom.codeFont = .monospacedSystemFont(ofSize: 17, weight: .regular)
        let c1 = DiffController(document: DiffParser.parse(Self.sampleA))
        let (host, view) = hostIOS(c1, style: custom)
        withExtendedLifetime(host) {
            var copied: String?; view.pasteboardWriter = { copied = $0 }
            XCTAssertGreaterThanOrEqual(view.resolvedStyle.codeFont.pointSize, 17)
            XCTAssertEqual(view.collectionView.numberOfSections, 2)
            c1.setFolded(true, fileID: 0); view.syncFromController(); XCTAssertEqual(view.collectionView.numberOfItems(inSection: 0), 0)
            c1.setFolded(false, fileID: 0); view.syncFromController(); XCTAssertGreaterThan(view.collectionView.numberOfItems(inSection: 0), 0)

            let ip = IndexPath(item: 1, section: 0)
            view.collectionView.selectItem(at: ip, animated: false, scrollPosition: []); view.collectionView.layoutIfNeeded()
            if let cell = view.collectionView.cellForItem(at: ip) { XCTAssertTrue(cell.accessibilityTraits.contains(.selected)) }
            view.copy(nil); XCTAssertEqual(copied, "let keep = 1")

            view.sync(controller: DiffController(document: DiffParser.parse(Self.sampleB)), style: .default)
            XCTAssertEqual(view.collectionView.numberOfSections, 1)
        }

        var wrapLines = ["diff --git a/W.swift b/W.swift", "--- a/W.swift", "+++ b/W.swift", "@@ -1,0 +1,60 @@"]
        for i in 1...60 { wrapLines.append("+\(String(repeating: "seg_\(i)_", count: 12))") }
        let (host2, view2) = hostIOS(DiffController(document: DiffParser.parse(wrapLines.joined(separator: "\n") + "\n"), wrapsLines: true), width: 420, height: 240)
        withExtendedLifetime(host2) {
            view2.collectionView.scrollToItem(at: IndexPath(item: 30, section: 0), at: .top, animated: false); view2.collectionView.layoutIfNeeded()
            let before = view2.topVisibleRowID; XCTAssertNotNil(before)
            view2.frame = CGRect(x: 0, y: 0, width: 240, height: 240); view2.layoutIfNeeded()
            XCTAssertEqual(view2.topVisibleRowID, before)
        }
    }
    #endif
}
