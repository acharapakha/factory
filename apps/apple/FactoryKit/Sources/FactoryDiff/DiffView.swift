import FactoryTheme
import SwiftUI

/// A stored change to read before a decision. It scrolls by itself, so it needs a height of its own.
public struct DiffView: View {
  @Environment(\.factoryTheme) private var theme
  @Environment(\.dynamicTypeSize) private var size
  @State private var controller = DiffController()
  @State private var isLooking = false
  @State private var query = ""
  @FocusState private var isWriting: Bool
  private let bytes: Data
  private var parsed: DiffChange?

  package init(parsed: DiffChange) {
    bytes = parsed.bytes
    self.parsed = parsed
  }

  /// The bytes as the factory keeps them. The caller has checked that they are those of the request.
  public init(bytes: Data) { self.bytes = bytes }

  public var body: some View {
    VStack(spacing: 0) {
      if let change = controller.change(of: bytes), let rows = controller.rows {
        let notices = VStack(spacing: FactorySpacing.sm) { notices(change, rows) }.padding(FactorySpacing.sm)
        if !change.problems.isEmpty || change.leftOutText(rows) != nil {
          // Very large text must leave room for the lines, so the notices scroll when they are higher.
          AtMost(height: 280) {
            ViewThatFits(in: .vertical) {
              notices
              ScrollView { notices }
            }
          }
          .layoutPriority(1)
        }
        tools(change)
        if change.files.isEmpty {
          Text("The change is empty.").factoryFont(.body).frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
          DiffList(controller: controller, look: DiffLook(theme: theme, size: size),
            rows: rows, target: controller.target, query: controller.query)
        }
      } else {
        ProgressView("Reading the change").frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    .foregroundStyle(theme.text)
    .background(theme.surface)
    .onChange(of: query) { controller.look(for: query) }
    .task(id: bytes) {
      if Task.isCancelled { return }
      (isLooking, query) = (false, "")
      await controller.load(bytes, parsed: parsed)
    }
  }

  @ViewBuilder private func notices(_ change: DiffChange, _ rows: DiffRows) -> some View {
    if let first = change.problems.first {
      FactoryBanner(tone: .danger, title: "This change can't be read completely", message: change.problemText) {
        Button("Show") { controller.show(DiffMatch(row: .line(first.line))) }.buttonStyle(.bordered).controlSize(.large)
      }
    }
    if let text = change.leftOutText(rows) {
      FactoryBanner(tone: .attention, title: "Not everything is shown", message: text) {}
    }
  }

  @ViewBuilder private func tools(_ change: DiffChange) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      ViewThatFits(in: .horizontal) {
        HStack(spacing: FactorySpacing.lg) { summary(change).lineLimit(1); Spacer(); buttons }
        VStack(alignment: .leading) { summary(change); HStack(spacing: FactorySpacing.lg) { buttons } }
      }
      if isLooking { search }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .padding(.horizontal, FactorySpacing.md)
    .buttonStyle(.plain)
  }

  private func summary(_ change: DiffChange) -> some View {
    Text(change.summary).factoryFont(.detail).foregroundStyle(theme.textSecondary)
  }

  @ViewBuilder private var buttons: some View {
    Button(controller.hasUnfolded ? "Fold all" : "Unfold all") { controller.foldAll(controller.hasUnfolded) }
      .toolLook(theme)
    Button("Find") { (isLooking, isWriting) = (true, true) }
      .keyboardShortcut("f").toolLook(theme)
  }

  private var search: some View {
    // The field stands in no layout that can change: with the first letter comes a count, and a field that moves for it
    // is a new one, without the keyboard.
    VStack(alignment: .leading) {
      field
      ViewThatFits(in: .horizontal) {
        HStack { places.fixedSize(); Spacer(); steps }
        VStack(alignment: .leading) { places; HStack { steps } }
      }
    }
  }

  private var field: some View {
    TextField("Find in the change", text: $query, prompt: Text("Find in the change").foregroundStyle(theme.textSecondary))
      .textFieldStyle(.roundedBorder).autocorrectionDisabled().focused($isWriting)
      .onSubmit { controller.step(1) }.frame(minHeight: FactoryMetrics.controlMin)
  }

  private var places: some View {
    Text(controller.searchText).factoryFont(.detail).foregroundStyle(theme.textSecondary)
  }

  private var steps: some View {
    Group {
      Button("Previous", systemImage: "chevron.up") { controller.step(-1) }.keyboardShortcut("g", modifiers: [.command, .shift])
      Button("Next", systemImage: "chevron.down") { controller.step(1) }.keyboardShortcut("g")
      Button("Close", systemImage: "xmark") { (isLooking, query) = (false, "") }.keyboardShortcut(.cancelAction)
    }
    .labelStyle(.iconOnly).toolLook(theme)
  }
}

/// SwiftUI needs the changing values to update the native list even when the controller stays the same.
struct DiffList {
  let controller: DiffController
  let look: DiffLook
  let rows: DiffRows
  let target: DiffController.Target?
  let query: String
}

extension View {
  fileprivate func toolLook(_ theme: FactoryTheme) -> some View {
    factoryFont(.detailStrong).foregroundStyle(theme.link)
      .frame(minWidth: FactoryMetrics.controlMin, minHeight: FactoryMetrics.controlMin).contentShape(.rect)
  }
}

private struct AtMost: Layout {
  let height: CGFloat
  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    subviews[0].sizeThatFits(.init(width: proposal.width, height: min(proposal.height ?? height, height)))
  }
  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews[0].place(at: bounds.origin, proposal: .init(bounds.size))
  }
}

private func count(_ count: Int, _ one: String, _ many: String) -> String { count == 1 ? "1 \(one)" : "\(count) \(many)" }

extension DiffController {
  var searchText: String {
    guard let matches = matches?.all else { return "Searching" }
    if query.isEmpty { return "" }
    return matches.isEmpty ? "Not found" : "\(match + 1) of \(matches.count == DiffMatches.most ? "the first " : "")\(count(matches.count, "place", "places"))"
  }
}

extension DiffChange {
  var summary: String {
    let written = writtenOut == 0 ? "" : ". \(count(writtenOut, "line has", "lines have")) characters written out, marked with !"
    return "\(count(fileCount, "file", "files")), +\(added) -\(removed)\(written)"
  }

  var problemText: String? {
    guard let first = problems.first else { return nil }
    let unread = lines.count { $0.kind == .unread }
    return "Line \(first.line + 1) of the change: \(first.reason) "
      + (problems.count > 1 ? "\(problems.count) files have such a place. " : "")
      + (unread > 0 ? "\(count(unread, "line is", "lines are")) shown as raw text and marked with ?." : "Lines may be missing.")
  }

  func leftOutText(_ rows: DiffRows) -> String? {
    let cutLines = rows.cutLines, closed = rows.closedLines
    let facts = [
      cutLines == 0 ? nil : "\(count(cutLines, "long line is", "long lines are")) cut. Press such a line to open it.",
      closed == 0
        ? nil : "\(count(closed, "line", "lines")) of binary content folded. Press a line GIT binary patch to open what follows it.",
    ].compactMap(\.self)
    return facts.isEmpty ? nil : facts.joined(separator: " ")
  }
}
