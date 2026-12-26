import Darwin
import FactoryDiff
import Foundation
import XCTest

#if canImport(AppKit)
import AppKit
#endif

final class DiffPerformanceTests: XCTestCase {
    private static func makeSingleHunk(addedLines: Int) -> Data {
        var out = "diff --git a/Large.swift b/Large.swift\n--- /dev/null\n+++ b/Large.swift\n@@ -0,0 +1,\(addedLines) @@\n"
        out.reserveCapacity(addedLines * 48 + 128)
        for i in 1...addedLines { out += "+let generatedEntry\(i) = computeRecord(index: \(i))\n" }
        return Data(out.utf8)
    }

    private static func makeManyFiles(fileCount: Int, changedPairsPerFile: Int) -> Data {
        var out = ""; out.reserveCapacity(fileCount * changedPairsPerFile * 130)
        let n = changedPairsPerFile * 2
        for f in 0..<fileCount {
            out += "diff --git a/M/File\(f).swift b/M/File\(f).swift\n--- a/M/File\(f).swift\n+++ b/M/File\(f).swift\n@@ -1,\(n) +1,\(n) @@\n"
            for g in 0..<changedPairsPerFile { out += " // ctx \(f)_\(g)\n-let old\(g) = legacy(\(g))\n+let new\(g) = modern(\(g))\n" }
        }
        return Data(out.utf8)
    }

    private static func memoryFootprintMB() -> Double? {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let kr = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) } }
        guard kr == KERN_SUCCESS, info.phys_footprint > 0 else { return nil }
        return Double(info.phys_footprint) / (1024.0 * 1024.0)
    }

    func testSingleHunkTwentyThousandAddedLinesLinearAndFast() async {
        let small = Self.makeSingleHunk(addedLines: 5_000), large = Self.makeSingleHunk(addedLines: 20_000)
        let t0 = CFAbsoluteTimeGetCurrent(); let sDoc = await DiffDocument.prepare(data: small); let sSec = max(0.0005, CFAbsoluteTimeGetCurrent() - t0)
        let t1 = CFAbsoluteTimeGetCurrent(); let lDoc = await DiffDocument.prepare(data: large); let lSec = CFAbsoluteTimeGetCurrent() - t1
        XCTAssertFalse(sDoc.isIncomplete); XCTAssertFalse(lDoc.isIncomplete)
        XCTAssertEqual(lDoc.totalAdditions, 20_000)
        XCTAssertLessThan(lSec, 1.0, "20k single-hunk took \(lSec)s")
        XCTAssertLessThan(lSec / sSec, 8.0, "4x input took \(lSec / sSec)x")
        print(String(format: "[FactoryDiff Perf] single_hunk_20k=%.2f ms (5k=%.2f ms, ratio=%.2fx)", lSec * 1000, sSec * 1000, lSec / sSec))
    }

    @MainActor
    func testManyFilesTwentyThousandChangedLinesLinearAndScrolls() async throws {
        let small = Self.makeManyFiles(fileCount: 50, changedPairsPerFile: 50), large = Self.makeManyFiles(fileCount: 200, changedPairsPerFile: 50)
        let t0 = CFAbsoluteTimeGetCurrent(); _ = await DiffDocument.prepare(data: small); let sSec = max(0.0005, CFAbsoluteTimeGetCurrent() - t0)
        let t1 = CFAbsoluteTimeGetCurrent(); let doc = await DiffDocument.prepare(data: large); let lSec = CFAbsoluteTimeGetCurrent() - t1
        XCTAssertFalse(doc.isIncomplete); XCTAssertEqual(doc.files.count, 200)
        XCTAssertGreaterThanOrEqual(doc.totalAdditions + doc.totalDeletions, 20_000)
        XCTAssertLessThan(lSec, 1.0, "20k many-files took \(lSec)s")
        XCTAssertLessThan(lSec / sSec, 8.0, "4x input took \(lSec / sSec)x")
        let memMB = try XCTUnwrap(Self.memoryFootprintMB(), "Failed to read memory footprint")
        XCTAssertLessThan(memMB, 200.0)

        #if canImport(AppKit)
        _ = NSApplication.shared
        let view = MacDiffView(controller: DiffController(document: doc))
        view.frame = NSRect(x: 0, y: 0, width: 1000, height: 700)
        let win = NSWindow(contentRect: view.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        win.contentView = view; win.layoutIfNeeded(); win.displayIfNeeded()
        withExtendedLifetime(win) {
            let startRow = view.topVisibleRowID, clip = view.scrollView.contentView
            clip.scroll(to: NSPoint(x: 0, y: max(1, view.tableView.bounds.height - clip.bounds.height) * 0.5))
            view.scrollView.reflectScrolledClipView(clip); win.displayIfNeeded()
            XCTAssertNotEqual(startRow, view.topVisibleRowID, "Scrolling 20k diff must display different rows")
        }
        win.orderOut(nil)
        #endif
        print(String(format: "[FactoryDiff Perf] many_files_20k=%.2f ms (5k=%.2f ms, ratio=%.2fx, mem=%.1f MB)", lSec * 1000, sSec * 1000, lSec / sSec, memMB))
    }
}
