import AuthenticationServices
import GoogleSignInSwift
import SwiftUI

@MainActor
final class AccountAction: ObservableObject {
    @Published private(set) var pending = false
    @Published var error: RequestMessage?
    private var task: Task<Void, Never>?
    private var attempt = UUID()

    func run(_ action: @escaping @MainActor () async throws -> Void) {
        guard !pending else { return }
        error = nil
        pending = true
        let identity = UUID()
        attempt = identity
        task = Task {
            do { try await action() }
            catch is CancellationError { }
            catch where !Task.isCancelled { self.error = authMessage(error) }
            catch { }
            if attempt == identity {
                pending = false
                task = nil
            }
        }
    }

    func cancel() {
        attempt = UUID()
        task?.cancel()
        task = nil
        pending = false
    }
}

let passwordRequirements: LocalizedStringKey = "Use 8–128 characters with uppercase and lowercase letters, a number, and a symbol."

func validNewPassword(_ password: String) -> Bool {
    (8...128).contains(password.utf16.count) && !password.utf8.contains(0)
        && ["[a-z]", "[A-Z]", "[0-9]", "[^a-zA-Z0-9\\s]"].allSatisfy {
            password.range(of: $0, options: .regularExpression) != nil
        }
}

struct AccountField<Content: View>: View {
    let title: LocalizedStringKey
    var icon: String? = nil
    @ViewBuilder let content: Content

    var body: some View {
        HStack(alignment: .center, spacing: 14) {
            if let icon {
                Image(systemName: icon)
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(MapPalette.green)
                    .frame(width: 20, alignment: .center)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(MapPalette.muted)
                    .accessibilityHidden(true)
                content
                    .font(.body)
                    .foregroundStyle(MapPalette.ink)
                    .tint(MapPalette.green)
                    .frame(minHeight: 28)
                    .contentShape(Rectangle())
                    .accessibilityLabel(title)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 10)
    }
}

struct AccountPrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.headline)
            .multilineTextAlignment(.center)
            .foregroundStyle(isEnabled ? MapPalette.surface : MapPalette.muted)
            .padding(.horizontal, 16)
            .padding(.vertical, 15)
            .frame(maxWidth: .infinity, minHeight: 54)
            .background(isEnabled ? MapPalette.green : MapPalette.wash, in: Capsule())
            .contentShape(Capsule())
            .opacity(configuration.isPressed ? 0.76 : 1)
    }
}

struct AuthView: View {
    @ObservedObject var session: AuthSession
    var onOpenSettings: (() -> Void)? = nil

    @StateObject private var action = AccountAction()
    @State private var step = Step.signIn
    @State private var name = ""
    @State private var email = ""
    @State private var password = ""
    @State private var passwordConfirmation = ""
    @State private var code = ""
    @State private var notice: LocalizedStringKey?
    @State private var providers: AuthProviders?
    @State private var providerLookupFailed = false
    @State private var lookupAttempt = 0
    @State private var appleNonce: String?
    @State private var showPassword = false
    @FocusState private var focused: Field?

    private enum Field { case name, email, password, passwordConfirmation, code }
    private enum Step: Equatable {
        case signIn, signUp, forgot, confirmEmail(String), secondFactor(String, appleUserID: String? = nil), reset(String)

        var title: LocalizedStringKey {
            switch self {
            case .signIn: "Sign in"
            case .signUp: "Create account"
            case .forgot: "Forgot password"
            case .confirmEmail: "Verify your email"
            case .secondFactor: "Verify your sign-in"
            case .reset: "Reset password"
            }
        }

        var button: LocalizedStringKey {
            switch self {
            case .forgot: "Send recovery email"
            case .secondFactor, .confirmEmail: "Verify code"
            default: title
            }
        }

        var subtitle: LocalizedStringKey {
            switch self {
            case .signIn: "Manage your vehicles, messages, and station activity."
            case .signUp: "Connect with EV stations and the driving community."
            case .forgot: "We'll send a recovery code to your email address."
            case .confirmEmail: "Check your inbox for the verification code."
            case .secondFactor: "Enter the 6-digit code from your authenticator app."
            case .reset: "Enter the token from your email and choose a new password."
            }
        }

        var icon: String {
            switch self {
            case .signIn: "bolt"
            case .signUp: "person.badge.plus"
            case .forgot, .confirmEmail: "envelope"
            case .secondFactor: "lock.shield"
            case .reset: "key"
            }
        }
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                header

                if let onOpenSettings {
                    AccountSettingsButton(action: onOpenSettings)
                        .disabled(busy)
                }

                if let notice {
                    Text(notice)
                        .fixedSize(horizontal: false, vertical: true)
                        .font(.subheadline)
                        .padding(14)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(MapPalette.wash, in: RoundedRectangle(cornerRadius: 14))
                }
                if let message = session.restoreError {
                    VStack(alignment: .leading, spacing: 4) {
                        RequestMessageText(message: message).foregroundStyle(MapPalette.failureText)
                        Button {
                            Task { await session.restore() }
                        } label: {
                            Text("Retry saved sign-in")
                                .frame(minHeight: 44)
                                .contentShape(Rectangle())
                        }
                    }
                }

                if step == .signIn || step == .signUp {
                    providerButtons
                }

                VStack(spacing: 10) {
                    fields.disabled(busy)
                    fieldInstructions
                        .font(.footnote)
                        .foregroundStyle(MapPalette.muted)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 4)
                }

                if let message = action.error {
                    Label {
                        RequestMessageText(message: message)
                    } icon: {
                        Image(systemName: "exclamationmark.circle")
                    }
                        .font(.subheadline)
                        .foregroundStyle(MapPalette.failureText)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(14)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(MapPalette.failure, in: RoundedRectangle(cornerRadius: 14))
                }

                Button { submit() } label: {
                    if action.pending {
                        ProgressView("Please wait…")
                            .tint(MapPalette.surface.opacity(0.7))
                    } else {
                        Text(step.button)
                    }
                }
                .buttonStyle(AccountPrimaryButtonStyle())
                .disabled(!canSubmit || busy)

                secondaryActions.disabled(busy)
            }
            .frame(maxWidth: 460)
            .padding(.horizontal, 28)
            .padding(.top, 36)
            .padding(.bottom, 44)
            .frame(maxWidth: .infinity)
        }
        .plugiFormStyle()
        .scrollDismissesKeyboard(.interactively)
        .task(id: lookupAttempt) {
            providerLookupFailed = false
            do {
                let result = try await session.providers()
                try Task.checkCancellation()
                providers = result
            } catch APIError.status(404, _) {
                providers = nil
            } catch where !Task.isCancelled {
                providerLookupFailed = true
            } catch { }
        }
        .onDisappear {
            appleNonce = nil
            action.cancel()
        }
    }

    private var busy: Bool { action.pending || appleNonce != nil }

    @ViewBuilder
    private var providerButtons: some View {
        if let providers, providers.apple {
            VStack(spacing: 12) {
                SignInWithAppleButton(.continue) { request in
                    focused = nil
                    notice = nil
                    action.error = nil
                    appleNonce = AppleSignInProof.configure(request)
                } onCompletion: { result in
                    guard let nonce = appleNonce else { return }
                    appleNonce = nil
                    action.run {
                        do {
                            let proof = try AppleSignInProof(authorization: result.get(), nonce: nonce)
                            if let challenge = try await session.signInWithApple(proof) {
                                move(to: .secondFactor(challenge, appleUserID: proof.userID))
                            }
                        } catch let error as ASAuthorizationError where error.code == .canceled {
                            return
                        }
                    }
                }
                .signInWithAppleButtonStyle(.black)
                .frame(height: 52)
                .clipShape(Capsule())

                if providers.google, GoogleSignInSetup.available {
                    GoogleSignInButton(scheme: .light, style: .wide) {
                        focused = nil
                        notice = nil
                        action.run {
                            let token = try await GoogleSignInSetup.identityToken()
                            if let challenge = try await session.signInWithGoogle(identityToken: token) {
                                move(to: .secondFactor(challenge))
                            }
                        }
                    }
                    .frame(height: 52)
                    .clipShape(Capsule())
                }
                HStack(spacing: 14) {
                    Rectangle().fill(MapPalette.line).frame(height: 0.5)
                    Text("or")
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(MapPalette.muted)
                        .fixedSize()
                    Rectangle().fill(MapPalette.line).frame(height: 0.5)
                }
                .padding(.vertical, 4)
            }
            .disabled(busy)
        } else if providerLookupFailed {
            Button("Retry Apple and Google sign-in options") { lookupAttempt += 1 }
                .frame(minHeight: 44)
                .disabled(busy)
        }
    }

    private var header: some View {
        VStack(spacing: 18) {
            ZStack {
                Circle()
                    .fill(MapPalette.green)
                    .frame(width: 68, height: 68)
                Image(systemName: (step == .signIn || step == .signUp) ? "bolt.fill" : step.icon)
                    .font(.system(size: 26, weight: .bold))
                    .foregroundStyle(MapPalette.lime)
            }
            .accessibilityHidden(true)
            .shadow(color: MapPalette.green.opacity(0.3), radius: 12, y: 4)

            VStack(spacing: 8) {
                Text(step.title)
                    .font(.title2.bold())
                    .foregroundStyle(MapPalette.ink)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)

                Text(step.subtitle)
                    .font(.subheadline)
                    .foregroundStyle(MapPalette.muted)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private var fields: some View {
        VStack(spacing: 10) {
            switch step {
            case .signIn:
                emailField
                passwordField("Password", new: false)
            case .signUp:
                inputField("Name") {
                    TextField("", text: $name, prompt: Text("Your name").foregroundStyle(MapPalette.muted))
                        .textContentType(.name)
                        .focused($focused, equals: .name)
                }
                emailField
                passwordField("Password", new: true)
                VStack(spacing: 6) {
                    inputField("Confirm password") {
                        SecureField("", text: $passwordConfirmation, prompt: Text("Re-enter password").foregroundStyle(MapPalette.muted))
                            .textContentType(.newPassword)
                            .focused($focused, equals: .passwordConfirmation)
                            .submitLabel(.done)
                            .onSubmit { submit() }
                    }
                    if !passwordConfirmation.isEmpty && !passwordsMatch {
                        Text("Passwords do not match.")
                            .font(.caption)
                            .foregroundStyle(MapPalette.failureText)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 4)
                    }
                }
            case .forgot:
                emailField
            case .confirmEmail, .secondFactor:
                inputField("Verification code") {
                    TextField("", text: $code, prompt: Text("6-digit code").foregroundStyle(MapPalette.muted))
                        .keyboardType(.numberPad)
                        .textContentType(.oneTimeCode)
                        .focused($focused, equals: .code)
                }
            case .reset:
                inputField("Recovery token") {
                    TextField("", text: $code, prompt: Text("Paste token from email").foregroundStyle(MapPalette.muted))
                        .textContentType(.oneTimeCode)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .focused($focused, equals: .code)
                }
                passwordField("New password", new: true)
            }
        }
    }

    private func inputField<Content: View>(_ label: LocalizedStringKey, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.caption)
                .foregroundStyle(MapPalette.muted)
            content()
                .font(.body)
                .foregroundStyle(MapPalette.ink)
                .tint(MapPalette.green)
                .frame(minHeight: 24)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(MapPalette.surface, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(MapPalette.line))
    }

    @ViewBuilder
    private var fieldInstructions: some View {
        switch step {
        case .signUp:
            if !password.isEmpty {
                Label(
                    validNewPassword(password) ? "Password meets requirements" : passwordRequirements,
                    systemImage: validNewPassword(password) ? "checkmark.circle.fill" : "xmark.circle"
                )
                .foregroundStyle(validNewPassword(password) ? MapPalette.green : MapPalette.failureText)
            } else {
                Text(passwordRequirements)
            }
        case .confirmEmail: Text("Enter the confirmation code sent to \(email).")
        case .secondFactor: Text("Enter the code from your authenticator app.")
        case .reset: Text("Enter the recovery token from your email. \(Text(passwordRequirements))")
        default: EmptyView()
        }
    }

    private var secondaryActions: some View {
        VStack(spacing: 12) {
            if step == .signIn {
                stepLink("Forgot password?", to: .forgot)
                    .font(.subheadline)
                    .foregroundStyle(MapPalette.muted)

                HStack(spacing: 4) {
                    Text("Don't have an account?")
                        .font(.subheadline)
                        .foregroundStyle(MapPalette.muted)
                    Button { move(to: .signUp) } label: {
                        Text("Sign up")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(MapPalette.green)
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                    }
                }
            } else {
                stepLink("Back to sign in", to: .signIn)
                    .foregroundStyle(MapPalette.muted)
            }
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
    }

    private func stepLink(_ title: LocalizedStringKey, to destination: Step) -> some View {
        Button {
            move(to: destination)
        } label: {
            Text(title)
                .padding(.horizontal, 12)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
    }

    private var emailField: some View {
        inputField("Email") {
            TextField("", text: $email, prompt: Text("name@example.com").foregroundStyle(MapPalette.muted))
                .textContentType(.username)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focused, equals: .email)
        }
    }

    private func passwordField(_ title: LocalizedStringKey, new: Bool) -> some View {
        inputField(title) {
            HStack(spacing: 4) {
                Group {
                    if showPassword {
                        TextField("", text: $password, prompt: Text("Enter password").foregroundStyle(MapPalette.muted))
                            .textContentType(new ? .newPassword : .password)
                    } else {
                        SecureField("", text: $password, prompt: Text("Enter password").foregroundStyle(MapPalette.muted))
                            .textContentType(new ? .newPassword : .password)
                    }
                }
                .focused($focused, equals: .password)
                .submitLabel(step == .signUp ? .next : .return)
                .onSubmit {
                    if step == .signUp { focused = .passwordConfirmation } else { submit() }
                }
                Button {
                    showPassword.toggle()
                } label: {
                    Image(systemName: showPassword ? "eye.slash" : "eye")
                        .font(.subheadline)
                        .foregroundStyle(MapPalette.muted)
                        .frame(width: 36, height: 36)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var trimmedEmail: String { email.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var passwordsMatch: Bool { password.utf8.elementsEqual(passwordConfirmation.utf8) }

    private var canSubmit: Bool {
        switch step {
        case .signIn: !trimmedEmail.isEmpty && !password.isEmpty
        case .signUp: !trimmedName.isEmpty && !trimmedEmail.isEmpty && validNewPassword(password) && passwordsMatch
        case .forgot: !trimmedEmail.isEmpty
        case .confirmEmail, .secondFactor: validAuthCode(code)
        case .reset: validRecoveryToken(code) && validNewPassword(password)
        }
    }

    private func move(to next: Step) {
        step = next
        code = ""
        password = ""
        passwordConfirmation = ""
        notice = nil
        action.error = nil
        showPassword = false
        switch next {
        case .confirmEmail, .secondFactor, .reset: focused = .code
        default: focused = nil
        }
    }

    private func submit() {
        guard canSubmit, !busy else { return }
        focused = nil
        notice = nil
        action.run {
            switch step {
            case .signIn:
                if let id = try await session.signIn(email: trimmedEmail, password: password) {
                    move(to: .secondFactor(id))
                }
            case .signUp:
                if let id = try await session.signUp(name: trimmedName, email: trimmedEmail, password: password) {
                    try Task.checkCancellation()
                    move(to: .confirmEmail(id))
                }
            case .confirmEmail(let id):
                try await session.verify(code: code, challenge: id, emailConfirmation: true)
            case .secondFactor(let id, let appleUserID):
                try await session.verify(code: code, challenge: id, emailConfirmation: false, appleUserID: appleUserID)
            case .forgot:
                let id = try await session.beginRecovery(email: trimmedEmail)
                try Task.checkCancellation()
                move(to: .reset(id))
                notice = "If your email is registered, a recovery token will arrive shortly."
            case .reset(let id):
                try await session.recover(challenge: id, token: code, password: password)
                try Task.checkCancellation()
                move(to: .signIn)
                notice = "Your password was updated. Sign in with your new password."
            }
        }
    }
}
