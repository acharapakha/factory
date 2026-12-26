import FactoryAPI
import FactoryModel
import SwiftUI

/// Stands before the screens of both apps: it signs in, chooses the project and settles a command from before. The
/// screens inside it get the source of the real factory.
public struct FactoryGate<Screens: View>: View {
  @State private var session: FactorySession
  @Environment(\.scenePhase) private var phase
  private let screens: (any FactorySource) -> Screens

  /// `service` names the app in the Keychain.
  public init(service: String, @ViewBuilder screens: @escaping (any FactorySource) -> Screens) {
    _session = State(initialValue: FactorySession(service: service))
    self.screens = screens
  }

  public var body: some View {
    Group {
      switch session.state {
      case .opening: ProgressView("Asking the factory")
      case .signedOut(let problem): SignInForm(session: session, problem: problem)
      case .waiting(let problem):
        ContentUnavailableView {
          Label("No answer", systemImage: "wifi.slash")
        } description: {
          Text(problem.text)
        } actions: {
          SignOutButton()
        }
      case .choosing(let projects):
        List(projects) { project in
          Button(project.name) { Task { await session.choose(project) } }
        }
      case .unsettled(let command, let why):
        ContentUnavailableView {
          Label("A request from before has no answer", systemImage: "questionmark.circle")
        } description: {
          Text(verbatim: "\(command.action.text). \(why.text)")
        } actions: {
          Button("Ask again") { Task { await session.ask() } }
          Button("Stop asking and go on") { Task { await session.giveUp() } }
        }
      case .open(let source): screens(source)
      }
    }
    .environment(session)
    .task(id: phase == .background) { if phase != .background { await session.run() } }
  }
}

private struct SignInForm: View {
  let session: FactorySession
  let problem: FactorySession.SignInProblem?
  @State private var address = ""
  @State private var login = ""

  var body: some View {
    Form {
      Section {
        TextField("Address", text: $address, prompt: Text(verbatim: "http://127.0.0.1:8090"))
        SecureField("Login", text: $login)
      } header: {
        Text("Sign in")
      } footer: {
        VStack(alignment: .leading) {
          Text("Make a login for this device in the terminal with login create, and paste it here once.")
          if let problem { Label(problem.text, systemImage: "exclamationmark.triangle") }
        }
      }
      Button("Sign in") {
        let given = login
        // It doesn't stay on the screen, whatever comes of it.
        login = ""
        Task { await session.signIn(address: address, login: given) }
      }
      .disabled(address.isEmpty || login.isEmpty)
    }
    .formStyle(.grouped)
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
  public init() {}

  public var body: some View {
    if let session {
      Button("Sign out", systemImage: "rectangle.portrait.and.arrow.right") { asks = true }
        .confirmationDialog("Sign out on this device?", isPresented: $asks) {
          Button("Sign out", role: .destructive) { session.signOut() }
        } message: {
          Text(
            session.signOutFailed
              ? "The last try could not remove everything. Unlock the device and try again."
              : session.keepsLogin
                ? "The login and the requests without an answer are removed from this device."
                : "This app can't keep the login, so it asks for it again at each start.")
        }
    }
  }
}
