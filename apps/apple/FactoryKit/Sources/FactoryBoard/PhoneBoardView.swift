import SwiftUI

/// Native iPhone board view: one project at a time, rendered as a state-grouped list.
/// Dependencies are plain sentences, only trouble gets a full tint, and arriving tickets
/// wait behind a harmless bottom dock button so nothing moves while reading.
public struct PhoneBoardView: View {
    public let snapshot: BoardSnapshot
    public let style: BoardStyle?
    /// Tickets that arrived while this screen was open; revealed only when the user taps the dock.
    public let arrivedTickets: [BoardTicketInput]
    public let onSelectCard: (String) -> Void
    public let onRevealArrived: () -> Void
    public let onRetrySource: ((String) -> Void)?

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var selectedProjectID: String?
    @State private var pendingRevealID: String?

    public init(
        snapshot: BoardSnapshot,
        style: BoardStyle? = nil,
        arrivedTickets: [BoardTicketInput] = [],
        onSelectCard: @escaping (String) -> Void = { _ in },
        onRevealArrived: @escaping () -> Void = {},
        onRetrySource: ((String) -> Void)? = nil
    ) {
        self.snapshot = snapshot
        self.style = style
        self.arrivedTickets = arrivedTickets
        self.onSelectCard = onSelectCard
        self.onRevealArrived = onRevealArrived
        self.onRetrySource = onRetrySource
    }

    private var resolvedStyle: BoardStyle {
        style ?? BoardStyle(colors: BoardColors.defaultColors(for: colorScheme))
    }

    private var activeProject: BoardProject? {
        if let selectedProjectID, let match = snapshot.projects.first(where: { $0.id == selectedProjectID }) {
            return match
        }
        return snapshot.projects.first
    }

    public var body: some View {
        let activeStyle = resolvedStyle
        ScrollViewReader { proxy in
            ZStack(alignment: .bottom) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        if snapshot.projects.count > 1 {
                            projectPicker(style: activeStyle)
                        }

                        if let project = activeProject {
                            sourceFreshnessLine(project: project, style: activeStyle)
                            BoardListView(
                                project: project,
                                snapshot: snapshot,
                                style: activeStyle,
                                foldLimit: 6,
                                softNonTroubleTint: true,
                                onSelect: onSelectCard,
                                onRetrySource: onRetrySource
                            )
                        } else {
                            Text("No projects are loaded.")
                                .font(activeStyle.fonts.body)
                                .foregroundStyle(activeStyle.colors.textSecondary)
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 12)
                    .padding(.bottom, arrivedTickets.isEmpty ? 24 : 84)
                }
                .background(activeStyle.colors.background)

                if let firstArrived = arrivedTickets.first {
                    arrivedDock(first: firstArrived, count: arrivedTickets.count, style: activeStyle, proxy: proxy)
                }
            }
            .onChange(of: snapshot.cardsByID.count) { _, _ in
                if let revealID = pendingRevealID, snapshot.cardsByID[revealID] != nil {
                    pendingRevealID = nil
                    if reduceMotion {
                        proxy.scrollTo(revealID, anchor: .top)
                    } else {
                        withAnimation {
                            proxy.scrollTo(revealID, anchor: .top)
                        }
                    }
                }
            }
        }
    }

    private func projectPicker(style: BoardStyle) -> some View {
        VStack(spacing: 8) {
            ForEach(snapshot.projects) { project in
                let isShown = project.id == activeProject?.id
                Button {
                    selectedProjectID = project.id
                } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Image(systemName: isShown ? "largecircle.fill.circle" : "circle")
                            .foregroundStyle(isShown ? style.colors.accent : style.colors.borderControl)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(project.name)
                                .font(style.fonts.bodyStrong)
                                .foregroundStyle(style.colors.heading)
                            Text(projectSummary(project))
                                .font(style.fonts.detail)
                                .foregroundStyle(style.colors.text)
                        }
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .frame(minHeight: 44)
                    .background(
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .fill(isShown ? style.colors.surfaceAlt : style.colors.surface)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 10, style: .continuous)
                            .strokeBorder(
                                isShown ? style.colors.accent : style.colors.borderControl,
                                lineWidth: isShown ? 2 : 1
                            )
                    )
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(isShown ? [.isButton, .isSelected] : .isButton)
                .accessibilityIdentifier("phone.board.project.\(project.id)")
            }
        }
    }

    @ViewBuilder
    private func sourceFreshnessLine(project: BoardProject, style: BoardStyle) -> some View {
        if project.readingStatus == .live, let sourceName = project.sourceName, let asOf = project.readingAsOf {
            Text("Tickets from \(sourceName), as of \(BoardFormatting.clock(asOf, now: Date())).")
                .font(style.fonts.small)
                .foregroundStyle(style.colors.textSecondary)
                .accessibilityIdentifier("phone.board.source")
        }
    }

    private func arrivedDock(
        first: BoardTicketInput,
        count: Int,
        style: BoardStyle,
        proxy: ScrollViewProxy
    ) -> some View {
        let parents = Set(arrivedTickets.compactMap(\.splitFrom))
        let fromSuffix = parents.count == 1 ? parents.first.map { " from \($0)" } ?? "" : ""
        return VStack(spacing: 0) {
            Divider()
            Button {
                selectedProjectID = first.projectId
                pendingRevealID = first.key
                onRevealArrived()
                if snapshot.cardsByID[first.key] != nil {
                    pendingRevealID = nil
                    proxy.scrollTo(first.key, anchor: .top)
                }
            } label: {
                Label("Show \(count) new\(fromSuffix)", systemImage: "arrow.down.circle")
                    .font(style.fonts.bodyStrong)
                    .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .accessibilityIdentifier("phone.board.showNew")
        }
        .background(style.colors.surface)
    }

    private func projectSummary(_ project: BoardProject) -> String {
        if project.cards.isEmpty && project.finished.isEmpty { return "No tickets" }
        if project.cards.isEmpty { return "All done" }
        let stuck = project.count(.stuck)
        let failed = project.count(.failed)
        let needsYou = project.count(.needsYou)
        let ready = project.count(.ready, .wasReady)
        let oldSuffix = project.readingStatus != .live
            ? project.readingAsOf.map { " as of \(BoardFormatting.clock($0, now: Date()))" } ?? ""
            : ""
        let parts: [String] = [
            stuck > 0 ? "\(stuck) stuck" : nil,
            failed > 0 ? "\(failed) failed" : nil,
            needsYou > 0 ? "\(needsYou) \(needsYou == 1 ? "needs" : "need") you" : nil,
            "\(ready) ready\(oldSuffix)",
        ].compactMap(\.self)
        return parts.joined(separator: ", ")
    }
}
