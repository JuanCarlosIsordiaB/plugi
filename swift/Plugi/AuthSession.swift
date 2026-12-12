import AuthenticationServices
import Foundation
import Security
import SwiftUI

private struct AuthTokens: Codable, Equatable {
    let accessToken: String
    let refreshToken: String
    var appleUserID: String?
}

// The creation marker belongs to the response, so it never enters the saved credentials.
private struct NewSessionReply: Decodable {
    var tokens: AuthTokens
    let newAccount: Bool?

    private enum CodingKeys: String, CodingKey { case newAccount }

    init(from decoder: Decoder) throws {
        tokens = try AuthTokens(from: decoder)
        let values = try decoder.container(keyedBy: CodingKeys.self)
        newAccount = try values.decodeIfPresent(Bool.self, forKey: .newAccount)
    }
}

private enum SignInReply: Decodable {
    case tokens(NewSessionReply)
    case secondFactor(String)

    private enum CodingKeys: String, CodingKey { case requiresTwoFactor, challengeId }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        if try values.decodeIfPresent(Bool.self, forKey: .requiresTwoFactor) == true {
            self = .secondFactor(try values.decode(String.self, forKey: .challengeId))
        } else {
            self = .tokens(try NewSessionReply(from: decoder))
        }
    }
}

struct AccountProfile: Decodable {
    let id: String
    let name: String
    let email: String
    let lastName: String?
    let avatar: String?
    let country: String?
    let language: String?
    let twoFactorEnabled: Bool
    let canChangePassword: Bool?
}

struct CurrentAccountSession: Decodable {
    let id: String
    let user: AccountProfile
}

private enum AuthStorageError: LocalizedError {
    case inaccessible

    var errorDescription: String? { "Could not access your saved sign-in. Unlock your device and try again." }
}

private struct AuthKeychain {
    // A Debug build pointed at another server must never send that server existing credentials.
    private func query() throws -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: (Bundle.main.bundleIdentifier ?? "Plugi") + ".auth",
            kSecAttrAccount as String: try StationAPI.baseURL().absoluteString,
        ]
    }

    func read() throws -> AuthTokens? {
        var request = try query()
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw AuthStorageError.inaccessible }
        return try JSONDecoder().decode(AuthTokens.self, from: data)
    }

    func save(_ tokens: AuthTokens) throws {
        let query = try query()
        let values: [String: Any] = [
            kSecValueData as String: try JSONEncoder().encode(tokens),
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        ]
        let status = SecItemUpdate(query as CFDictionary, values as CFDictionary)
        if status == errSecSuccess { return }
        guard status == errSecItemNotFound,
              SecItemAdd(query.merging(values) { _, new in new } as CFDictionary, nil) == errSecSuccess else {
            throw AuthStorageError.inaccessible
        }
    }

    func remove() throws {
        let status = SecItemDelete(try query() as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw AuthStorageError.inaccessible }
    }
}

@MainActor
final class AuthSession: ObservableObject {
    @Published private(set) var isSignedIn = false
    @Published private(set) var sessionID = UUID()
    @Published private(set) var offersVehicleSetup = false
    @Published private(set) var restoreError: RequestMessage?
    @Published var blockedConversationIDs = Set<UUID>()

    private let keychain = AuthKeychain()
    private let api = APIClient()
    private var tokens: AuthTokens?
    private var refreshTask: Task<AuthTokens, Error>?
    private var didRestore = false

    func restore() async {
        guard !didRestore, tokens == nil else { return }
        do {
            let saved = try keychain.read()
            didRestore = true
            restoreError = nil
            if let saved {
                tokens = saved
                await checkAppleCredential()
                guard tokens != nil else { return }
                isSignedIn = true
                // Keep the saved sign-in on connectivity failures. Protected screens can retry.
                let _: CurrentAccountSession? = try? await authorized("GET", "/auth/session")
            }
        } catch {
            restoreError = authMessage(error)
        }
    }

    func signIn(email: String, password: String) async throws -> String? {
        try await signIn(path: "/auth/sign-in", body: ["email": email, "password": password])
    }

    func providers() async throws -> AuthProviders {
        try await api.send("GET", "/auth/providers", expected: [200])
    }

    func signInWithGoogle(identityToken: String) async throws -> String? {
        try await signIn(path: "/auth/providers/google", body: ["identityToken": identityToken])
    }

    func signInWithApple(_ proof: AppleSignInProof) async throws -> String? {
        try await signIn(path: "/auth/providers/apple", body: proof, appleUserID: proof.userID)
    }

    private func signIn(path: String, body: any Encodable, appleUserID: String? = nil) async throws -> String? {
        try Task.checkCancellation()
        let identity = sessionID
        let reply: SignInReply = try await api.send("POST", path, body: body, expected: [200])
        try Task.checkCancellation()
        guard identity == sessionID, !isSignedIn else { throw CancellationError() }
        switch reply {
        case .tokens(var result):
            result.tokens.appleUserID = appleUserID
            try start(result.tokens, newAccount: result.newAccount == true)
            return nil
        case .secondFactor(let challenge): return challenge
        }
    }

    func signUp(name: String, email: String, password: String) async throws -> String? {
        struct AnyReply: Decodable {
            let challengeId: String?
            let accessToken: String?
            let refreshToken: String?
            let newAccount: Bool?
        }
        let reply: AnyReply = try await api.send("POST", "/auth/sign-up",
            body: ["name": name, "email": email, "password": password], expected: [201])
        if let id = reply.challengeId { return id }
        guard let access = reply.accessToken, let refresh = reply.refreshToken else {
            throw APIError.invalidResponse
        }
        try start(AuthTokens(accessToken: access, refreshToken: refresh, appleUserID: nil),
                  newAccount: reply.newAccount == true)
        return nil
    }

    func verify(code: String, challenge: String, emailConfirmation: Bool, appleUserID: String? = nil) async throws {
        guard validAuthCode(code) else { throw APIError.status(400, "Enter a six-digit code.") }
        let identity = sessionID
        let path = emailConfirmation ? "/auth/verify-email/" : "/auth/2fa/sign-in/"
        var result: NewSessionReply = try await api.send("POST", path + code,
            headers: ["x-challenge-id": challenge], expected: [emailConfirmation ? 201 : 200])
        try Task.checkCancellation()
        guard identity == sessionID, !isSignedIn else { throw CancellationError() }
        result.tokens.appleUserID = appleUserID
        try start(result.tokens, newAccount: emailConfirmation && result.newAccount == true)
    }

    func beginRecovery(email: String) async throws -> String {
        struct Reply: Decodable { let id: String }
        let reply: Reply = try await api.send("POST", "/auth/forgot-password", body: ["email": email], expected: [201])
        return reply.id
    }

    func recover(challenge: String, token: String, password: String) async throws {
        guard validRecoveryToken(token) else { throw APIError.status(400, "Enter the recovery token from your email.") }
        let _: String = try await api.send("POST", "/auth/reset-password/" + token, body: ["password": password],
            headers: ["x-challenge-id": challenge], expected: [201])
    }

    func authorized<Response: Decodable>(
        _ method: String, _ path: String, body: (any Encodable)? = nil, query: [URLQueryItem] = [],
        decoder: JSONDecoder = JSONDecoder()
    ) async throws -> Response {
        guard let original = tokens else { throw expired() }
        let identity = sessionID
        func send(_ pair: AuthTokens) async throws -> Response {
            try Task.checkCancellation()
            guard identity == sessionID else { throw expired() }
            let result: Response = try await api.send(method, path, body: body, query: query,
                headers: ["Authorization": "Bearer " + pair.accessToken], decoder: decoder)
            guard identity == sessionID else { throw expired() }
            return result
        }
        do {
            return try await send(original)
        } catch APIError.status(401, let message) {
            guard identity == sessionID, let current = tokens else { throw expired() }
            // An invalid TOTP is also a 401. Confirm the access token before replaying a code.
            if current == original && (path.hasPrefix("/account/2fa/verify/") || path.hasPrefix("/account/2fa/disable/")) {
                do {
                    let _: CurrentAccountSession = try await api.send("GET", "/auth/session",
                        headers: ["Authorization": "Bearer " + original.accessToken])
                } catch APIError.status(401, _) {
                    let next = try await refreshed(original, identity: identity)
                    return try await send(next)
                }
                throw APIError.status(401, message)
            }
            let next = try await refreshed(original, identity: identity)
            return try await send(next)
        }
    }

    private func refreshed(_ original: AuthTokens, identity: UUID) async throws -> AuthTokens {
        guard identity == sessionID, let current = tokens else { throw expired() }
        if current != original { return current }
        if let refreshTask { return try await refreshTask.value }
        // The task owns persistence and cleanup so every waiter sees the rotated credentials.
        let task = Task<AuthTokens, Error> {
            defer { if identity == sessionID { refreshTask = nil } }
            do {
                var next: AuthTokens = try await api.send("POST", "/auth/refresh",
                    headers: ["Authorization": "Bearer " + original.refreshToken], expected: [201])
                guard identity == sessionID, tokens == original else {
                    await discardServerSession(next)
                    throw expired()
                }
                next.appleUserID = original.appleUserID
                do { try keychain.save(next) }
                catch { try end(); throw error }
                tokens = next
                return next
            } catch APIError.status(401, _) {
                if identity == sessionID { try end() }
                throw expired()
            }
        }
        refreshTask = task
        return try await task.value
    }

    func finishVehicleSetup() {
        offersVehicleSetup = false
    }

    private func start(_ pair: AuthTokens, newAccount: Bool) throws {
        try keychain.save(pair)
        tokens = pair
        didRestore = true
        restoreError = nil
        blockedConversationIDs.removeAll()
        sessionID = UUID()
        offersVehicleSetup = newAccount
        isSignedIn = true
    }

    func checkAppleCredential() async {
        guard let userID = tokens?.appleUserID else { return }
        let identity = sessionID
        let state = try? await ASAuthorizationAppleIDProvider().credentialState(forUserID: userID)
        guard identity == sessionID, state == .revoked || state == .notFound, let revoked = tokens else { return }
        do { try end() }
        catch { restoreError = authMessage(error) }
        await discardServerSession(revoked)
    }

    private func discardServerSession(_ discarded: AuthTokens) async {
        // Use only this discarded session's credentials, even if a different user has since signed in.
        do {
            let _: APIEmpty = try await api.send("POST", "/auth/logout",
                headers: ["Authorization": "Bearer " + discarded.accessToken])
        } catch APIError.status(401, _) {
            guard let rotated: AuthTokens = try? await api.send("POST", "/auth/refresh",
                headers: ["Authorization": "Bearer " + discarded.refreshToken], expected: [201]) else { return }
            let _: APIEmpty? = try? await api.send("POST", "/auth/logout",
                headers: ["Authorization": "Bearer " + rotated.accessToken])
        } catch { }
    }

    func signOut() async throws {
        let identity = sessionID
        let _: APIEmpty = try await authorized("POST", "/auth/logout")
        if identity == sessionID { try end() }
    }

    func end() throws {
        refreshTask = nil
        tokens = nil
        blockedConversationIDs.removeAll()
        sessionID = UUID()
        offersVehicleSetup = false
        isSignedIn = false
        try keychain.remove()
    }

    private func expired() -> APIError { .status(401, "Sign in again to continue.") }
}

func validAuthCode(_ value: String) -> Bool {
    value.utf8.count == 6 && value.utf8.allSatisfy { (48...57).contains($0) }
}

func validRecoveryToken(_ value: String) -> Bool {
    value.utf8.count == 64 && value.utf8.allSatisfy { (48...57).contains($0) || (97...102).contains($0) }
}

func authMessage(_ error: Error) -> RequestMessage {
    switch error {
    case is URLError:
        .localized("Cannot reach Plugi. Check your connection and try again.")
    case is AuthStorageError:
        .localized("Could not access your saved sign-in. Unlock your device and try again.")
    case APIError.invalidResponse:
        .localized("The Plugi server returned an unexpected response.")
    case APIError.status(_, let message):
        .server(message)
    case let error as PhotoUploadError:
        .server(error.description)
    default:
        .localized("The request could not be completed. Please try again.")
    }
}
