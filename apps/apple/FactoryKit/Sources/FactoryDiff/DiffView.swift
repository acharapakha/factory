import SwiftUI

/// SwiftUI diff viewer backed by `NSTableView` on macOS and `UICollectionView` on iOS.
public struct DiffView: View {
    @State private var ownedController = DiffController()
    private let externalController: DiffController?
    private let inputData: Data?, inputDocument: DiffDocument?
    private let style: DiffStyle, initialWrapsLines: Bool, showsToolbar: Bool

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @FocusState private var isFindFocused: Bool

    public init(data: Data, style: DiffStyle = .default, wrapsLines: Bool = false, showsToolbar: Bool = true) {
        externalController = nil; inputData = data; inputDocument = nil
        self.style = style; initialWrapsLines = wrapsLines; self.showsToolbar = showsToolbar
    }
    public init(text: String, style: DiffStyle = .default, wrapsLines: Bool = false, showsToolbar: Bool = true) {
        self.init(data: Data(text.utf8), style: style, wrapsLines: wrapsLines, showsToolbar: showsToolbar)
    }
    public init(document: DiffDocument, style: DiffStyle = .default, wrapsLines: Bool = false, showsToolbar: Bool = true) {
        externalController = nil; inputData = nil; inputDocument = document
        self.style = style; initialWrapsLines = wrapsLines; self.showsToolbar = showsToolbar
    }
    public init(controller: DiffController, style: DiffStyle = .default, showsToolbar: Bool = true) {
        externalController = controller; inputData = nil; inputDocument = nil
        self.style = style; initialWrapsLines = controller.wrapsLines; self.showsToolbar = showsToolbar
    }

    private var activeController: DiffController { externalController ?? ownedController }

    private var resolvedStyle: DiffStyle {
        #if canImport(AppKit)
        style.usesDynamicType ? style.scaled(by: Self.macScale(for: dynamicTypeSize)) : style
        #else
        style
        #endif
    }

    public var body: some View {
        let controller = activeController, doc = controller.document
        VStack(spacing: 0) {
            if showsToolbar { toolbar(controller, doc); Divider() }
            if controller.isFindPresented { findBar(controller); Divider() }
            if doc.isIncomplete { banner("exclamationmark.triangle.fill", incompleteMessage(doc.parseWarnings), warning: true); Divider() }
            if doc.binaryFileCount > 0 {
                banner("doc.questionmark", "Not shown: content of \(doc.binaryFileCount) binary \(doc.binaryFileCount == 1 ? "file" : "files").", warning: true); Divider()
            }
            if doc.writtenOutLineCount > 0 {
                banner("eye.trianglebadge.exclamationmark", "Hidden characters or non-UTF-8 bytes are written out in \(doc.writtenOutLineCount) \(doc.writtenOutLineCount == 1 ? "line" : "lines"), marked with !.", warning: false); Divider()
            }
            if controller.isLoading {
                ProgressView("Preparing change…").frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if doc.isEmpty {
                Text("No code changes").foregroundStyle(.secondary).frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                PlatformDiffRepresentable(controller: controller, style: resolvedStyle, docID: doc.id, folds: controller.foldedFileIDs, wraps: controller.wrapsLines, search: controller.searchResult, match: controller.currentMatchIndex, scroll: controller.scrollRequest)
            }
        }
        .task(id: inputData) {
            guard externalController == nil, let inputData else { return }
            ownedController.wrapsLines = initialWrapsLines
            await ownedController.loadAndWait(data: inputData)
        }
        .task(id: inputDocument?.id) {
            guard externalController == nil, let inputDocument else { return }
            ownedController.wrapsLines = initialWrapsLines
            ownedController.load(inputDocument)
        }
    }

    @ViewBuilder
    private func toolbar(_ controller: DiffController, _ doc: DiffDocument) -> some View {
        HStack(spacing: 12) {
            Menu {
                ForEach(doc.files) { file in
                    Button { controller.jumpToFile(id: file.id) } label: {
                        let tail = file.isBinary ? "(Binary)" : "+\(file.additions) −\(file.deletions)"
                        Text([file.displayPath, file.modeSummary, tail].compactMap { $0 }.joined(separator: "  "))
                    }
                }
            } label: {
                Label("\(doc.files.count) \(doc.files.count == 1 ? "file" : "files")  +\(doc.totalAdditions) −\(doc.totalDeletions)", systemImage: "doc.text.magnifyingglass").lineLimit(1)
            }.disabled(doc.files.isEmpty)
            Spacer(minLength: 8)
            Toggle("Wrap", isOn: Binding(get: { controller.wrapsLines }, set: { controller.wrapsLines = $0 }))
                .toggleStyle(.switch).fixedSize()
            Button {
                if controller.isFindPresented { controller.dismissFind() } else { controller.presentFind(); isFindFocused = true }
            } label: { Label("Find", systemImage: "magnifyingglass").labelStyle(.iconOnly) }.accessibilityLabel("Find in change")
        }.padding(.horizontal, 12).padding(.vertical, 8)
    }

    @ViewBuilder
    private func findBar(_ controller: DiffController) -> some View {
        HStack(spacing: 8) {
            TextField("Find in change", text: Binding(get: { controller.searchQuery }, set: { controller.updateSearch($0) }))
                .textFieldStyle(.roundedBorder).focused($isFindFocused).onSubmit { controller.nextMatch() }
            if !controller.searchQuery.isEmpty {
                Text(matchLabel(controller)).font(.footnote.monospacedDigit()).foregroundStyle(.secondary).fixedSize()
            }
            Button { controller.previousMatch() } label: { Image(systemName: "chevron.up") }.disabled(controller.searchResult.matches.isEmpty).accessibilityLabel("Previous match")
            Button { controller.nextMatch() } label: { Image(systemName: "chevron.down") }.disabled(controller.searchResult.matches.isEmpty).accessibilityLabel("Next match")
            Button { controller.dismissFind() } label: { Image(systemName: "xmark") }.accessibilityLabel("Close find")
        }.padding(.horizontal, 12).padding(.vertical, 6)
    }

    @ViewBuilder
    private func banner(_ icon: String, _ text: String, warning: Bool) -> some View {
        HStack(spacing: 8) {
            Image(systemName: icon).foregroundStyle(warning ? .orange : .secondary).accessibilityHidden(true)
            Text(text).font(.footnote).foregroundStyle(warning ? .primary : .secondary).lineLimit(2)
            Spacer(minLength: 0)
        }.padding(.horizontal, 12).padding(.vertical, 6)
    }

    private func incompleteMessage(_ w: [DiffParseWarning]) -> String {
        guard let first = w.first else { return "" }
        return w.count == 1
            ? "Change could not be read completely (line \(first.lineNumber)): \(first.reason)"
            : "Change could not be read completely (\(w.count) notices; first at line \(first.lineNumber)): \(first.reason)"
    }

    private func matchLabel(_ c: DiffController) -> String {
        if c.isSearching { return "Searching…" }
        let total = c.searchResult.matches.count; guard total > 0 else { return "No matches" }
        let cur = (c.currentMatchIndex ?? 0) + 1
        return c.searchResult.isPartial ? "\(cur) of \(total)+ (partial)" : "\(cur) of \(total)"
    }

    private static func macScale(for size: DynamicTypeSize) -> CGFloat {
        switch size {
        case .xSmall: 0.82; case .small: 0.90; case .medium: 0.95; case .large: 1.00
        case .xLarge: 1.12; case .xxLarge: 1.24; case .xxxLarge: 1.38
        case .accessibility1: 1.55; case .accessibility2: 1.75; case .accessibility3: 1.95
        case .accessibility4: 2.15; case .accessibility5: 2.35
        @unknown default: 1.0
        }
    }
}

private struct PlatformDiffRepresentable {
    let controller: DiffController, style: DiffStyle, docID: UUID, folds: Set<Int>
    let wraps: Bool, search: DiffSearchResult, match: Int?, scroll: DiffScrollRequest?
}
#if canImport(AppKit)
extension PlatformDiffRepresentable: NSViewRepresentable {
    func makeNSView(context: Context) -> MacDiffView { MacDiffView(controller: controller, style: style) }
    func updateNSView(_ v: MacDiffView, context: Context) { v.sync(controller: controller, style: style) }
}
#elseif canImport(UIKit)
extension PlatformDiffRepresentable: UIViewRepresentable {
    func makeUIView(context: Context) -> IOSDiffView { IOSDiffView(controller: controller, style: style) }
    func updateUIView(_ v: IOSDiffView, context: Context) { v.sync(controller: controller, style: style) }
}
#endif
