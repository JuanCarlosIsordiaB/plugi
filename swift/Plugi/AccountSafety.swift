import SwiftUI

enum PlugiLinks {
    // TODO(coordinator): Replace these placeholders with the published support and privacy policy URLs
    // before App Store submission. They are intentionally non-production example.com addresses.
    static let support = URL(string: "https://example.com/plugi/support")!
    static let privacy = URL(string: "https://example.com/plugi/privacy")!
}

private struct BlockedUser: Decodable, Identifiable {
    let id: String
    let label: String
    let blockedAt: String
}

private struct BlockedUsersPage: Decodable {
    let blocked: [BlockedUser]
}

struct BlockedUsersView: View {
    @ObservedObject var session: AuthSession
    @StateObject private var action = AccountAction()
    @Environment(\.locale) private var locale
    @State private var blocked: [BlockedUser]?
    @State private var unblocking: BlockedUser?

    var body: some View {
        List {
            if let blocked {
                if blocked.isEmpty {
                    Text("You have not blocked anyone.")
                        .foregroundStyle(MapPalette.muted)
                        .plugiRowStyle()
                } else {
                    Section {
                        ForEach(blocked) { item in
                            HStack {
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(LocalizedStringKey(item.label)).font(.headline).foregroundStyle(MapPalette.ink)
                                    Text("Blocked \(contactTimestamp(item.blockedAt, locale: locale))")
                                        .font(.caption)
                                        .foregroundStyle(MapPalette.muted)
                                }
                                Spacer()
                                Button("Unblock") { unblocking = item }
                                    .font(.subheadline.weight(.semibold))
                                    .buttonStyle(.borderless)
                                    .frame(minHeight: 44)
                            }
                            .plugiRowStyle()
                        }
                    } footer: {
                        Text("Photos from blocked authors are hidden from you.")
                    }
                }
            }
            if let message = action.error {
                RequestMessageText(message: message).foregroundStyle(MapPalette.failureText).plugiRowStyle()
                Button("Retry") { load() }.plugiRowStyle()
            }
            if action.pending { ProgressView("Please wait…").plugiRowStyle() }
        }
        .disabled(action.pending)
        .listStyle(.insetGrouped)
        .plugiFormStyle()
        .navigationTitle("Blocked users")
        .task { load() }
        .refreshable { load() }
        .alert("Unblock this author?", isPresented: Binding(
            get: { unblocking != nil }, set: { if !$0 { unblocking = nil } }
        ), presenting: unblocking) { item in
            Button("Unblock") { unblock(item) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("Their photos will be visible to you again.")
        }
    }

    private func load() {
        action.run {
            let page: BlockedUsersPage = try await session.authorized("GET", "/account/blocked-users")
            blocked = page.blocked
        }
    }

    private func unblock(_ item: BlockedUser) {
        action.run {
            let _: APIEmpty = try await session.authorized("DELETE", "/account/blocked-users/" + item.id)
            blocked?.removeAll { $0.id == item.id }
        }
    }
}

struct DeleteAccountView: View {
    @ObservedObject var session: AuthSession
    /// Password accounts confirm with their password; provider-only accounts need a recent sign-in.
    let usesPassword: Bool
    /// Accounts with two-factor authentication also confirm with an authenticator code.
    let needsCode: Bool
    @StateObject private var action = AccountAction()
    @State private var password = ""
    @State private var code = ""
    @State private var confirming = false

    var body: some View {
        Form {
            Section {
                VStack(alignment: .leading, spacing: 10) {
                    Label("This cannot be undone", systemImage: "exclamationmark.triangle")
                        .font(.headline)
                        .foregroundStyle(MapPalette.failureText)
                    Text("Deleting your account permanently removes your profile, sign-in methods, favorites, vehicles, conversations, photos, reports you filed about photos, and blocks. Charger status reports stay without your name. Every session is signed out.")
                        .font(.subheadline)
                        .foregroundStyle(MapPalette.muted)
                }
                .padding(.vertical, 6)
                .plugiRowStyle()
            }
            if usesPassword {
                Section {
                    AccountField(title: "Password") {
                        SecureField("Password", text: $password).textContentType(.password)
                    }
                    .plugiRowStyle()
                } footer: {
                    Text("Enter your password to confirm.")
                }
            } else {
                Section {
                    Text("For your security, you must have signed in within the last 10 minutes. If deletion fails, sign out, sign in again, and return here.")
                        .font(.subheadline)
                        .foregroundStyle(MapPalette.muted)
                        .plugiRowStyle()
                }
            }
            if needsCode {
                Section {
                    AccountField(title: "Six-digit authenticator code") {
                        TextField("Six-digit authenticator code", text: $code)
                            .textContentType(.oneTimeCode)
                            .keyboardType(.numberPad)
                    }
                    .plugiRowStyle()
                }
            }
            Section {
                if let message = action.error {
                    RequestMessageText(message: message).foregroundStyle(MapPalette.failureText).plugiRowStyle()
                }
                Button("Delete account", role: .destructive) { confirming = true }
                    .font(.body.weight(.semibold))
                    .disabled(action.pending || !ready)
                    .plugiRowStyle()
                if action.pending { ProgressView("Deleting account…").plugiRowStyle() }
            }
        }
        .plugiFormStyle()
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle("Delete account")
        .interactiveDismissDisabled(action.pending)
        .alert("Delete your account?", isPresented: $confirming) {
            Button("Delete account", role: .destructive) { delete() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Your account and its data will be permanently deleted.")
        }
    }

    private var ready: Bool {
        (!usesPassword || !password.isEmpty) && (!needsCode || code.wholeMatch(of: /[0-9]{6}/) != nil)
    }

    private func delete() {
        action.run {
            var body: [String: String] = [:]
            if usesPassword { body["password"] = password }
            if needsCode { body["code"] = code }
            do {
                let _: APIEmpty = try await session.authorized("POST", "/account/delete", body: body)
            } catch APIError.status(let status, let message) {
                throw APIError.status(status, deletionMessage(status, server: message))
            }
            password = ""
            // The server revoked every session; clear the local credentials.
            try session.end()
        }
    }

    private func deletionMessage(_ status: Int, server: String) -> String {
        switch status {
        case 400 where needsCode: "Check your password and authenticator code, then try again."
        case 400 where usesPassword: "The password is incorrect. Check it and try again."
        case 403: "For your security, sign out, sign in again, and delete your account within 10 minutes."
        case 409: "Your account is already being deleted. Try again in a moment."
        case 429: "Too many attempts. Wait a few minutes and try again."
        default: server
        }
    }
}
