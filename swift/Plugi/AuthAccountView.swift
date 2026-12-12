import SwiftUI
import UIKit

struct AccountView: View {
    @ObservedObject var session: AuthSession

    var body: some View {
        AccountAccess(session: session) {
            SignedInAccount(session: session)
        }
    }
}

private struct SignedInAccount: View {
    @ObservedObject var session: AuthSession
    @StateObject private var action = AccountAction()
    @State private var profile: AccountProfile?
    @State private var loading = false
    @State private var loadError: RequestMessage?

    var body: some View {
        List {
            if let profile {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Image(systemName: "person.crop.circle")
                            .font(.system(size: 22, weight: .medium))
                            .foregroundStyle(MapPalette.green)
                            .frame(width: 46, height: 46)
                            .background(MapPalette.lime, in: RoundedRectangle(cornerRadius: 12))
                            .accessibilityHidden(true)

                        Text(profile.name)
                            .font(.title2.weight(.semibold))
                            .foregroundStyle(MapPalette.ink)
                            .accessibilityAddTraits(.isHeader)
                        Text(profile.email)
                            .font(.subheadline)
                            .foregroundStyle(MapPalette.muted)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 12)
                    .plugiRowStyle()
                }
                Section("Settings") {
                    NavigationLink {
                        EditProfileView(session: session, profile: profile) { self.profile = $0 }
                    } label: {
                        settingsLabel("Edit profile", icon: "person")
                    }
                    .plugiRowStyle()
                    if profile.canChangePassword ?? true {
                        NavigationLink {
                            ChangePasswordView(session: session)
                        } label: {
                            settingsLabel("Change password", icon: "key")
                        }
                        .plugiRowStyle()
                    }
                    NavigationLink {
                        AuthenticatorSettings(session: session, enabled: profile.twoFactorEnabled,
                                              usesPassword: profile.canChangePassword ?? true) {
                            await load()
                        }
                    } label: {
                        settingsLabel("Two-factor authentication", icon: "lock.shield")
                    }
                    .plugiRowStyle()
                    NavigationLink {
                        ActiveSessionsView(session: session)
                    } label: {
                        settingsLabel("Active sessions", icon: "iphone")
                    }
                    .plugiRowStyle()
                    NavigationLink {
                        BlockedUsersView(session: session)
                    } label: {
                        settingsLabel("Blocked users", icon: "hand.raised")
                    }
                    .plugiRowStyle()
                }
                Section {
                    NavigationLink {
                        DeleteAccountView(session: session, usesPassword: profile.canChangePassword ?? true,
                                          needsCode: profile.twoFactorEnabled)
                    } label: {
                        Label {
                            Text("Delete account").foregroundStyle(MapPalette.failureText)
                        } icon: {
                            Image(systemName: "trash").foregroundStyle(MapPalette.failureText)
                                .accessibilityHidden(true)
                        }
                        .padding(.vertical, 4)
                    }
                    .plugiRowStyle()
                }
            } else if loading {
                ProgressView("Loading profile…").plugiRowStyle()
            } else if let loadError {
                Section {
                    RequestMessageText(message: loadError).foregroundStyle(MapPalette.failureText).plugiRowStyle()
                    Button("Retry") { Task { await load() } }
                        .plugiRowStyle()
                }
            }
            Section {
                if let message = action.error { RequestMessageText(message: message).foregroundStyle(MapPalette.failureText).plugiRowStyle() }
                Button("Sign out", role: .destructive) {
                    action.run { try await session.signOut() }
                }
                .disabled(action.pending)
                .plugiRowStyle()
                if action.pending { ProgressView("Signing out…").plugiRowStyle() }
            }
        }
        .listStyle(.insetGrouped)
        .plugiFormStyle()
        .navigationTitle("Profile and security")
        .task { await load() }
        .refreshable { await load() }
    }

    private func settingsLabel(_ title: LocalizedStringKey, icon: String) -> some View {
        Label {
            Text(title).foregroundStyle(MapPalette.ink)
        } icon: {
            Image(systemName: icon)
                .foregroundStyle(MapPalette.muted)
                .accessibilityHidden(true)
        }
        .padding(.vertical, 4)
    }

    private func load() async {
        guard !loading else { return }
        loading = true
        loadError = nil
        defer { loading = false }
        do {
            let result: AccountProfile = try await session.authorized("GET", "/account/profile")
            try Task.checkCancellation()
            profile = result
        } catch where !Task.isCancelled {
            profile = nil
            loadError = authMessage(error)
        } catch { }
    }
}

private enum ProfileField: String, CaseIterable {
    case name, lastName, avatar, country, language

    var label: LocalizedStringKey {
        switch self {
        case .name: "Name"
        case .lastName: "Last name"
        case .avatar: "Avatar URL"
        case .country: "Country"
        case .language: "Language"
        }
    }
}

private struct EditProfileView: View {
    @ObservedObject var session: AuthSession
    let onSave: (AccountProfile) -> Void

    @Environment(\.dismiss) private var dismiss
    @StateObject private var action = AccountAction()
    @State private var draft: [ProfileField: String]
    private let original: [ProfileField: String]

    init(session: AuthSession, profile: AccountProfile, onSave: @escaping (AccountProfile) -> Void) {
        self.session = session
        self.onSave = onSave
        let values: [ProfileField: String] = [.name: profile.name, .lastName: profile.lastName ?? "",
            .avatar: profile.avatar ?? "", .country: profile.country ?? "", .language: profile.language ?? ""]
        original = values
        _draft = State(initialValue: values)
    }

    private var changes: [String: String] {
        var result = [String: String]()
        for field in ProfileField.allCases {
            let value = draft[field, default: ""].trimmingCharacters(in: .whitespacesAndNewlines)
            if value != original[field] { result[field.rawValue] = value }
        }
        return result
    }

    var body: some View {
        Form {
            Section {
                ForEach(ProfileField.allCases, id: \.self) { field in
                    AccountField(title: field.label) {
                        TextField(field.label, text: Binding(get: { draft[field, default: ""] },
                                                           set: { draft[field] = $0 }))
                            .keyboardType(field == .avatar ? .URL : .default)
                            .textInputAutocapitalization(field == .avatar ? .never : .words)
                            .autocorrectionDisabled(field == .avatar)
                    }
                    .plugiRowStyle()
                }
            } footer: {
                if changes.values.contains("") { Text("Each changed field needs a value.") }
            }
            Section {
                if let message = action.error { RequestMessageText(message: message).foregroundStyle(MapPalette.failureText).plugiRowStyle() }
                Button("Save profile") {
                    action.run {
                        let updated: AccountProfile = try await session.authorized("PUT", "/account/profile", body: changes)
                        onSave(updated)
                        dismiss()
                    }
                }
                .buttonStyle(AccountPrimaryButtonStyle())
                .disabled(action.pending || changes.isEmpty || changes.values.contains(""))
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                if action.pending { ProgressView("Saving…").plugiRowStyle() }
            }
        }
        .plugiFormStyle()
        .navigationTitle("Edit profile")
        .scrollDismissesKeyboard(.interactively)
    }
}

private struct ChangePasswordView: View {
    @ObservedObject var session: AuthSession
    @StateObject private var action = AccountAction()
    @State private var current = ""
    @State private var next = ""

    var body: some View {
        Form {
            Section {
                AccountField(title: "Current password") {
                    SecureField("Current password", text: $current).textContentType(.password)
                }
                .plugiRowStyle()
                AccountField(title: "New password") {
                    SecureField("New password", text: $next).textContentType(.newPassword)
                }
                .plugiRowStyle()
            } footer: {
                Text("\(Text(passwordRequirements)) Changing your password signs you out of all sessions.")
            }
            Section {
                if let message = action.error { RequestMessageText(message: message).foregroundStyle(MapPalette.failureText).plugiRowStyle() }
                Button("Change password") {
                    action.run {
                        let _: APIEmpty = try await session.authorized("PUT", "/account/profile/password",
                            body: ["currentPassword": current, "newPassword": next])
                        try session.end()
                    }
                }
                .buttonStyle(AccountPrimaryButtonStyle())
                .disabled(action.pending || current.isEmpty || !validNewPassword(next))
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.clear)
                if action.pending { ProgressView("Updating password…").plugiRowStyle() }
            }
        }
        .plugiFormStyle()
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle("Change password")
    }
}

private struct AuthenticatorSettings: View {
    @ObservedObject var session: AuthSession
    @State var enabled: Bool
    /// Password accounts confirm setup with their password; provider-only accounts need a recent sign-in.
    let usesPassword: Bool
    let onChange: () async -> Void
    @StateObject private var action = AccountAction()
    @State private var setup: Setup?
    @State private var code = ""
    @State private var password = ""
    @State private var recoveryCode: String?

    private struct ChangeReply: Decodable { let recoveryCode: String? }

    private struct Setup: Decodable {
        let secret: String
        let qrCode: String

        var image: UIImage? {
            guard let value = qrCode.split(separator: ",", maxSplits: 1).last,
                  let data = Data(base64Encoded: String(value)) else { return nil }
            return UIImage(data: data)
        }
    }

    var body: some View {
        Form {
            Section {
                LabeledContent("Authenticator") { Text(enabled ? "Enabled" : "Disabled") }
                    .plugiRowStyle()
            }
            if let recoveryCode {
                Section("Save your recovery code") {
                    Text("If you lose your authenticator, use this code on the Plugi website to sign in once and turn off two-factor authentication. Store it somewhere safe: it won't be shown again.")
                        .foregroundStyle(MapPalette.muted)
                        .plugiRowStyle()
                    Text(recoveryCode).font(.body.monospaced()).textSelection(.enabled).privacySensitive()
                        .plugiRowStyle()
                }
            }
            if let setup {
                Section("Add Plugi to your authenticator") {
                    if let image = setup.image {
                        Image(uiImage: image).interpolation(.none).resizable().scaledToFit()
                            .frame(maxWidth: 220).accessibilityLabel("Authenticator setup QR code")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .plugiRowStyle()
                    }
                    Text("Use this setup key if you cannot scan the code.")
                        .foregroundStyle(MapPalette.muted)
                        .plugiRowStyle()
                    Text(setup.secret).font(.body.monospaced()).textSelection(.enabled).privacySensitive()
                        .plugiRowStyle()
                }
            }
            Section {
                if enabled || setup != nil {
                    AccountField(title: "Six-digit authenticator code") {
                        TextField("Six-digit authenticator code", text: $code)
                            .textContentType(.oneTimeCode)
                            .keyboardType(.numberPad)
                    }
                    .plugiRowStyle()
                    Button(enabled ? "Disable two-factor authentication" : "Verify and enable", role: enabled ? .destructive : nil) {
                        action.run {
                            let path = enabled ? "/account/2fa/disable/" : "/account/2fa/verify/"
                            let reply: ChangeReply = try await session.authorized("POST", path + code)
                            recoveryCode = reply.recoveryCode
                            enabled.toggle()
                            self.setup = nil
                            code = ""
                            await onChange()
                        }
                    }
                    .disabled(!validAuthCode(code) || action.pending)
                    .plugiRowStyle()
                } else {
                    if usesPassword {
                        AccountField(title: "Password") {
                            SecureField("Password", text: $password).textContentType(.password)
                        }
                        .plugiRowStyle()
                    }
                    Button("Set up authenticator") {
                        action.run {
                            setup = try await session.authorized("POST", "/account/2fa/enable",
                                body: usesPassword ? ["password": password] : [:])
                            password = ""
                        }
                    }
                    .disabled(action.pending || (usesPassword && password.isEmpty))
                    .plugiRowStyle()
                }
                if let message = action.error { RequestMessageText(message: message).foregroundStyle(MapPalette.failureText).plugiRowStyle() }
                if action.pending { ProgressView("Please wait…").plugiRowStyle() }
            }
        }
        .plugiFormStyle()
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle("Two-factor authentication")
    }
}

private struct ActiveSessionsView: View {
    @ObservedObject var session: AuthSession
    @StateObject private var action = AccountAction()
    @State private var sessions: [DeviceSession]?
    @Environment(\.locale) private var locale
    @State private var currentID: String?
    @State private var revokeTarget: Target?

    private struct DeviceSession: Decodable, Identifiable {
        let id: String
        let userAgent: String?
        let lastUsedAt: String

        func lastUsedLabel(locale: Locale) -> String {
            guard let date = try? Date(lastUsedAt, strategy: .iso8601.year().month().day()
                .time(includingFractionalSeconds: true)) else { return lastUsedAt }
            return date.formatted(.dateTime.year().month(.abbreviated).day().hour().minute().locale(locale))
        }
    }

    private enum Target: Identifiable {
        case single(String), all

        var id: String {
            switch self { case .single(let id): id; case .all: "all" }
        }
    }

    var body: some View {
        List {
            if let sessions {
                Section {
                    ForEach(sessions) { item in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(item.id == currentID ? "This session" : "Other session")
                                .font(.headline)
                                .foregroundStyle(MapPalette.ink)
                            if let agent = item.userAgent, !agent.isEmpty { Text(agent).font(.caption) }
                            Text("Last used \(item.lastUsedLabel(locale: locale))").font(.caption).foregroundStyle(MapPalette.muted)
                            Button("Sign out this session", role: .destructive) { revokeTarget = .single(item.id) }
                                .frame(minHeight: 44)
                        }
                        .padding(.vertical, 4)
                        .plugiRowStyle()
                    }
                }
                if sessions.isEmpty { Text("No active sessions.").plugiRowStyle() }
                else {
                    Button("Sign out all sessions", role: .destructive) { revokeTarget = .all }
                        .plugiRowStyle()
                }
            }
            if let message = action.error {
                RequestMessageText(message: message).foregroundStyle(MapPalette.failureText).plugiRowStyle()
                Button("Reload sessions") { load() }
                    .plugiRowStyle()
            }
            if action.pending { ProgressView("Please wait…").plugiRowStyle() }
        }
        .disabled(action.pending)
        .listStyle(.insetGrouped)
        .plugiFormStyle()
        .navigationTitle("Active sessions")
        .task { load() }
        .alert(item: $revokeTarget) { target in
            let all = target.id == "all"
            return Alert(title: Text(all ? "Sign out all sessions?" : "Sign out this session?"),
                         message: Text(all ? "All devices, including this one, will need to sign in again." :
                                        "The selected session will need to sign in again."),
                         primaryButton: .destructive(Text("Sign out")) { revoke(target) },
                         secondaryButton: .cancel())
        }
    }

    private func load() {
        action.run {
            let current: CurrentAccountSession = try await session.authorized("GET", "/auth/session")
            let devices: [DeviceSession] = try await session.authorized("GET", "/account/sessions")
            currentID = current.id
            sessions = devices
        }
    }

    private func revoke(_ target: Target) {
        action.run {
            switch target {
            case .all:
                let _: APIEmpty = try await session.authorized("POST", "/account/sessions/delete-all")
                try session.end()
            case .single(let id):
                let _: APIEmpty = try await session.authorized("DELETE", "/account/sessions/" + id)
                if id == currentID { try session.end() }
                else { sessions?.removeAll { $0.id == id } }
            }
        }
    }
}
