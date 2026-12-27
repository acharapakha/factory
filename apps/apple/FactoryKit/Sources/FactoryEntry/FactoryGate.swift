import FactoryAPI
import FactoryModel
import FactoryTheme
import SwiftUI

/// Stands before the screens of both apps: it signs in, chooses the project and settles a command from before. The
/// screens inside it get the desk of the real factory. The app owns the one session and gives it to every window.
public struct FactoryGate<Screens: View>: View {
  private let session: FactorySession
  @Environment(\.scenePhase) private var phase
  @Environment(\.factoryTheme) private var theme
  private let screens: (FactoryDesk) -> Screens

  public init(_ session: FactorySession, @ViewBuilder screens: @escaping (FactoryDesk) -> Screens) {
    self.session = session
    self.screens = screens
  }

  public var body: some View {
    VStack(spacing: 0) {
      // In large words it can be higher than the window. Then it scrolls with its buttons, and the screens keep their half.
      if session.shownEnd != nil || session.stuck != nil {
        ViewThatFits(in: .vertical) {
          notice
          ScrollView { notice }
        }
      }
      if case .open(let desk) = session.state {
        screens(desk)
      } else {
        page
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(theme.background)
          .factoryTheme(theme)
      }
    }
    .environment(session)
    .task(id: phase == .background) { if phase != .background { await session.run() } }
    #if os(iOS)
      .background(PrivacyCover(theme: theme))
    #endif
  }

  @ViewBuilder private var notice: some View {
    if let end = session.shownEnd {
      FactoryBanner(
        tone: end.answer == .done ? .success : .attention, title: "A request from before has ended",
        message: "\(end.command.action.text). \(end.answer.text)"
          + (session.stuckEnd == end.command.id ? " \(CommandController.stuckText)" : "")
      ) {
        Button("OK") { Task { await session.seen(end.command.id) } }.controlSize(.large)
      }
      .padding(FactorySpacing.sm)
      .background(theme.background)
      .factoryTheme(theme)
    } else if let command = session.stuck {
      StuckNote(session: session, command: command, signIn: session.signInID)
        .padding(FactorySpacing.sm)
        .background(theme.background)
        .factoryTheme(theme)
    }
  }

  @ViewBuilder private var page: some View {
    switch session.state {
    case .opening, .entering, .open: ProgressView("Asking the factory")
    case .signedOut(let problem): SignInForm(session: session, problem: problem)
    case .waiting(let problem):
      Notice(title: "No answer", message: problem.text) { SignOutButton() }
    case .choosing(let projects):
      Notice(title: "Choose a project", message: nil, tone: .neutral) {
        ForEach(projects) { project in
          Button(project.name) { Task { await session.choose(project) } }
        }
        SignOutButton()
      }
    case .unsettled(let command, let why):
      Notice(title: "A request from before has no answer", message: "\(command.action.text). \(why.text)") {
        Button("Ask again") { Task { await session.ask() } }
        GoOnButton(title: "Stop asking and go on", session: session, id: command.id, signIn: session.signInID)
        SignOutButton()
      }
    case .unclear(let unreadable, let ofOthers):
      Notice(
        title: "Requests from before are not settled",
        message: [
          ofOthers > 0 ? "Sent with an earlier login: \(ofOthers). The factory shows this login no receipt." : nil,
          unreadable > 0 ? "Notes that this app can't read: \(unreadable)." : nil,
          "They may have been carried out. Look at the present state before you decide anew. They stay noted on this device.",
        ].compactMap(\.self).joined(separator: " ")
      ) {
        GoOnButton(title: "Go on", session: session, id: nil, signIn: session.signInID)
        SignOutButton()
      }
    }
  }
}

private struct Notice<Actions: View>: View {
  let title: String
  let message: String?
  var tone = FactoryTone.attention
  @ViewBuilder let actions: Actions

  var body: some View {
    ScrollView {
      FactoryEmptyState(title: title, message: message, tone: tone) {
        VStack(alignment: .leading, spacing: FactorySpacing.sm) { actions }
          .buttonStyle(.bordered).controlSize(.large)
      }
      .frame(maxWidth: 560)
      .padding(FactorySpacing.lg)
    }
    .defaultScrollAnchor(.center, for: .alignment)
  }
}

/// The one way on when no receipt can come. It names only what the owner has just tried to send.
private struct StuckNote: View {
  let session: FactorySession
  let command: FactoryCommand
  let signIn: UUID
  @State private var problem: SourceProblem?

  var body: some View {
    FactoryEmptyState(
      title: "The same request was sent before",
      message:
        "\(command.action.text): an earlier login on this device has sent it, and this login can't learn how it ended. Check on the board or in the terminal first whether it was done. A second one could act twice.",
      tone: .attention
    ) {
      VStack(alignment: .leading, spacing: FactorySpacing.sm) {
        Button("I have checked, let me send it again") {
          Task { problem = await session.answerStuck(command.id, signIn: signIn, sendAgain: true) }
        }
        Button("Not now") { Task { _ = await session.answerStuck(command.id, signIn: signIn, sendAgain: false) } }
      }
      .buttonStyle(.bordered).controlSize(.large)
    }
    .alert("Not possible now", isPresented: Binding(get: { problem != nil }, set: { if !$0 { problem = nil } })) {
    } message: {
      Text("\(problem?.textOnce ?? "") The earlier request stays noted, and nothing was sent.")
    }
  }
}

private struct GoOnButton: View {
  let title: String
  let session: FactorySession
  let id: FactoryCommand.ID?
  let signIn: UUID
  @State private var failed = false

  var body: some View {
    Button(title) { Task { failed = await !session.giveUp(id, signIn: signIn) } }
      .notRemoved($failed)
  }
}
extension View {
  fileprivate func notRemoved(_ failed: Binding<Bool>) -> some View {
    alert("Not everything could be removed", isPresented: failed) {
    } message: {
      Text("Unlock the device and try again.")
    }
  }
}

private struct SignInForm: View {
  let session: FactorySession
  let problem: FactorySession.SignInProblem?
  @Environment(\.factoryTheme) private var theme
  @State private var address = ""
  @State private var login = ""

  var body: some View {
    Form {
      Section {
        TextField(
          "Address", text: $address,
          prompt: Text("Address, such as \("http://127.0.0.1:8090")").foregroundStyle(theme.textSecondary))
        SecureField("Login", text: $login, prompt: Text("Login from the terminal").foregroundStyle(theme.textSecondary))
      } header: {
        Text("Sign in").factoryFont(.h3).foregroundStyle(theme.heading)
      } footer: {
        VStack(alignment: .leading, spacing: FactorySpacing.md) {
          Text("Make a login for this device in the terminal with login create, and paste it here once.")
            .factoryFont(.detail).foregroundStyle(theme.textSecondary)
          if let problem { FactoryBanner(tone: .attention, title: "Not signed in", message: problem.text) }
        }
      }
      .listRowBackground(theme.surface)
      Button("Sign in") {
        let given = login
        // It doesn't stay on the screen, whatever comes of it.
        login = ""
        Task { await session.signIn(address: address, login: given) }
      }
      .keyboardShortcut(.defaultAction)
      .disabled(address.isEmpty || login.isEmpty)
      .listRowBackground(theme.surface)
    }
    .formStyle(.grouped)
    .scrollContentBackground(.hidden)
    .autocorrectionDisabled()
    #if os(iOS)
      .textInputAutocapitalization(.never)
    #endif
    .onAppear { address = session.address }
  }
}

/// Ends the sign-in on this device. It shows nothing on the made-up factory.
public struct SignOutButton: View {
  @Environment(FactorySession.self) private var session: FactorySession?
  @State private var asks = false
  @State private var failed = false
  public init() {}

  public var body: some View {
    if let session {
      Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right") { asks = true }
        .confirmationDialog("Sign out on this device?", isPresented: $asks) {
          Button("Sign out", role: .destructive) { Task { failed = await !session.signOut() } }
        } message: {
          Text(
            session.keepsLogin
              ? "The login and the notes of its requests are removed from this device."
              : "This app can't keep the login, so it asks for it again at each start.")
        }
        .notRemoved($failed)
    }
  }
}
