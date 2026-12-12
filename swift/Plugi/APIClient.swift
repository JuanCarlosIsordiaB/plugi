import Foundation

struct APIEmpty: Decodable {}

enum APIError: LocalizedError {
    case status(Int, String)
    case invalidResponse

    var errorDescription: String? {
        switch self {
        case .status(_, let message): message
        case .invalidResponse: "The Plugi server returned an unexpected response."
        }
    }
}

struct APIClient: Sendable {
    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        return URLSession(configuration: configuration)
    }()

    @MainActor
    func send<Response: Decodable>(
        _ method: String,
        _ path: String,
        body: (any Encodable)? = nil,
        query: [URLQueryItem] = [],
        headers: [String: String] = [:],
        expected: Set<Int>? = nil,
        decoder: JSONDecoder = JSONDecoder()
    ) async throws -> Response {
        var url = try StationAPI.baseURL()
        url.append(path: path.trimmingCharacters(in: CharacterSet(charactersIn: "/")))
        if !query.isEmpty { url.append(queryItems: query) }

        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        for (key, value) in headers { request.setValue(value, forHTTPHeaderField: key) }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(body)
        }

        let (data, response) = try await Self.session.data(for: request)
        guard let response = response as? HTTPURLResponse else { throw APIError.invalidResponse }
        let status = response.statusCode
        guard expected?.contains(status) ?? (200..<300).contains(status) else {
            let error = try? JSONDecoder().decode(ServerError.self, from: data)
            throw APIError.status(status, error?.message ?? "The request could not be completed. Try again.")
        }
        if Response.self == APIEmpty.self { return try decoder.decode(Response.self, from: Data("{}".utf8)) }
        if Response.self == String.self, let value = String(data: data, encoding: .utf8) {
            if let decoded = try? JSONDecoder().decode(Response.self, from: data) { return decoded }
            return try JSONDecoder().decode(Response.self, from: JSONEncoder().encode(value))
        }
        return try decoder.decode(Response.self, from: data)
    }
}

private struct ServerError: Decodable {
    let message: String

    private enum CodingKeys: String, CodingKey { case message }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        if let messages = try? values.decode([String].self, forKey: .message) {
            message = messages.joined(separator: "\n")
        } else {
            message = try values.decode(String.self, forKey: .message)
        }
    }
}

func localizedAPIError(_ description: String, locale: Locale, in bundle: Bundle = .main) -> String {
    guard locale.language.languageCode?.identifier == "es" else { return description }
    let fallback = appString("The request could not be completed. Please try again.", locale: locale, in: bundle)
    guard let spanish = appLocalizationBundle(for: locale, in: bundle) else { return fallback }
    let messages = description.split(separator: "\n").map { detail in
        spanish.localizedString(forKey: String(detail), value: fallback, table: "APIErrors")
    }
    return messages.isEmpty ? fallback : messages.joined(separator: "\n")
}
