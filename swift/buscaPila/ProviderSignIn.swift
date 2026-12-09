import AuthenticationServices
import CryptoKit
import GoogleSignIn
import UIKit

struct AuthProviders: Decodable {
    let google: Bool
    let apple: Bool
}

private func signInNonce() -> String {
    SymmetricKey(size: .bits256).withUnsafeBytes { bytes in
        bytes.map { String(format: "%02x", $0) }.joined()
    }
}

struct AppleSignInProof: Encodable {
    let identityToken: String
    let authorizationCode: String
    let nonce: String
    let name: String?
    let userID: String

    private enum CodingKeys: String, CodingKey { case identityToken, authorizationCode, nonce, name }

    static func configure(_ request: ASAuthorizationAppleIDRequest) -> String {
        let nonce = signInNonce()
        request.requestedScopes = [.fullName, .email]
        request.nonce = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
        return nonce
    }

    init(authorization: ASAuthorization, nonce: String) throws {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              !credential.user.isEmpty,
              let token = credential.identityToken.flatMap({ String(data: $0, encoding: .utf8) }), !token.isEmpty,
              let code = credential.authorizationCode.flatMap({ String(data: $0, encoding: .utf8) }), !code.isEmpty else {
            throw APIError.invalidResponse
        }
        self.identityToken = token
        self.authorizationCode = code
        self.nonce = nonce
        self.userID = credential.user
        let name = credential.fullName.map { PersonNameComponentsFormatter().string(from: $0) }
        self.name = name.flatMap { $0.isEmpty ? nil : $0 }
    }
}

@MainActor
enum GoogleSignInSetup {
    private static var callbackScheme: String? {
        let info = Bundle.main.infoDictionary
        let suffix = ".apps.googleusercontent.com"
        guard let client = info?["GIDClientID"] as? String, client.hasSuffix(suffix),
              let server = info?["GIDServerClientID"] as? String, server.hasSuffix(suffix), server != client,
              let types = info?["CFBundleURLTypes"] as? [[String: Any]] else { return nil }
        let scheme = client.components(separatedBy: ".").reversed().joined(separator: ".")
        let schemes = types.compactMap { $0["CFBundleURLSchemes"] as? [String] }.flatMap { $0 }
        return schemes.contains(scheme) ? scheme : nil
    }

    static var available: Bool { callbackScheme != nil }

    static func handles(_ url: URL) -> Bool {
        guard let callbackScheme else { return false }
        return url.scheme == callbackScheme
    }

    static func identityToken() async throws -> String {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
        guard available, var presenter = scene?.keyWindow?.rootViewController else {
            throw APIError.status(503, "Google sign-in is unavailable. Try again later.")
        }
        while let presented = presenter.presentedViewController { presenter = presented }

        let sdk = GIDSignIn.sharedInstance
        do {
            let result = try await sdk.signIn(withPresenting: presenter, hint: nil, additionalScopes: nil, nonce: signInNonce())
            // The app authenticates with buscaPila and never calls Google APIs.
            defer { sdk.signOut() }
            try Task.checkCancellation()
            guard let token = result.user.idToken?.tokenString, !token.isEmpty else { throw APIError.invalidResponse }
            return token
        } catch let error as NSError where error.domain == kGIDSignInErrorDomain && error.code == GIDSignInError.canceled.rawValue {
            throw CancellationError()
        }
    }
}
