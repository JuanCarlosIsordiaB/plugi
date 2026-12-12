import Foundation
import SwiftUI

struct StationViewport: Equatable, Sendable {
    let south: Double
    let west: Double
    let north: Double
    let east: Double

    static let limit = 200

    var queryItems: [URLQueryItem] {
        [
            URLQueryItem(name: "south", value: String(south)),
            URLQueryItem(name: "west", value: String(west)),
            URLQueryItem(name: "north", value: String(north)),
            URLQueryItem(name: "east", value: String(east)),
            URLQueryItem(name: "limit", value: String(Self.limit)),
        ]
    }
}

struct Station: Decodable, Identifiable, Sendable {
    let id: UUID
    let name: String
    let address: String
    let latitude: Double
    let longitude: Double
    let counts: ChargerCounts
    let latestReportAt: Date?
    let nextStatusChangeAt: Date?
    let statusAsOf: Date
    let chargers: [Charger]?
}

struct ChargerCounts: Decodable, Sendable {
    let available: Int
    let occupied: Int
    let outOfService: Int
    let unreported: Int

    private enum CodingKeys: String, CodingKey {
        case available, occupied, unreported
        case outOfService = "out_of_service"
    }
}

struct StationDetail: Decodable, Sendable {
    let name: String
    let address: String
    let statusAsOf: Date
    let counts: ChargerCounts
    let nextStatusChangeAt: Date?
    let chargers: [Charger]
    // Photos of the station itself, not of its chargers; absent from older servers.
    var photoCount: Int? = nil
    var latestPhotoThumbnailUrl: URL? = nil
}

struct Charger: Decodable, Identifiable, Sendable {
    let id: UUID
    let label: String
    let connectorTypes: [String]
    let status: ChargerStatus
    let latestReportAt: Date?
    let occupiedUntil: Date?
    let latitude: Double?
    let longitude: Double?
    let availableByTimer: Bool
    // Present on station detail responses; absent from older servers and list responses.
    var photoCount: Int? = nil
    var latestPhotoThumbnailUrl: URL? = nil

    func connectors(locale: Locale) -> String {
        if connectorTypes.isEmpty { return appString("Connector types unavailable", locale: locale) }
        return connectorTypes.map { Self.connectorLabel($0, locale: locale) }.joined(separator: ", ")
    }

    func connectorShortLabels(locale: Locale) -> [String] {
        connectorTypes.map { Self.connectorLabel($0, locale: locale, short: true) }
    }

    static func connectorLabel(_ code: String, locale: Locale, short: Bool = false, fallback: String? = nil) -> String {
        let label = short ? shortLabels[code] ?? connectorLabels[code] : connectorLabels[code]
        return label.map { appString($0, locale: locale) } ?? fallback ?? code
    }

    private static let shortLabels: [String: String.LocalizationValue] = [
        "j1772": "J1772",
        "type_2": "Type 2",
        "ccs1": "CCS1",
        "ccs2": "CCS2",
        "chademo": "CHAdeMO",
        "nacs": "NACS",
        "gbt_ac": "GB/T AC",
        "gbt_dc": "GB/T DC",
        "household_outlet": "Outlet",
        "nema_14_50": "14-50",
    ]

    private static let connectorLabels: [String: String.LocalizationValue] = [
        "j1772": "Type 1 (J1772)",
        "type_2": "Type 2 (Mennekes)",
        "ccs1": "CCS Combo 1",
        "ccs2": "CCS Combo 2",
        "chademo": "CHAdeMO",
        "nacs": "NACS (J3400)",
        "gbt_ac": "GB/T AC",
        "gbt_dc": "GB/T DC",
        "household_outlet": "Household outlet",
        "nema_14_50": "NEMA 14-50",
    ]
}

enum ChargerStatus: String, Decodable, Sendable {
    case available, occupied, unreported
    case outOfService = "out_of_service"

    var title: LocalizedStringKey {
        switch self {
        case .available: "Available"
        case .occupied: "Occupied"
        case .outOfService: "Out of service"
        case .unreported: "Unreported"
        }
    }

    var symbol: String {
        switch self {
        case .available: "checkmark.circle"
        case .occupied: "clock"
        case .outOfService: "exclamationmark.circle"
        case .unreported: "questionmark.circle"
        }
    }
}

struct StationAPI: Sendable {
    func stations(in viewport: StationViewport, includeChargers: Bool = false) async throws -> [Station] {
        var query = viewport.queryItems
        if includeChargers { query.append(URLQueryItem(name: "includeChargers", value: "true")) }
        return try await get("stations", queryItems: query)
    }

    func station(id: UUID) async throws -> StationDetail {
        try await get("stations/\(id.uuidString.lowercased())")
    }

    private func get<Response: Decodable>(
        _ path: String,
        queryItems: [URLQueryItem] = []
    ) async throws -> Response {
        var url = try Self.baseURL()
        url.append(path: path)
        if !queryItems.isEmpty { url.append(queryItems: queryItems) }

        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let response = response as? HTTPURLResponse else {
            throw StationAPIError.unexpectedResponse
        }
        switch response.statusCode {
        case 200:
            return try Self.decoder().decode(Response.self, from: data)
        case 400: throw StationAPIError.invalidRequest
        case 404 where queryItems.isEmpty: throw StationAPIError.stationUnavailable
        default: throw StationAPIError.unexpectedResponse
        }
    }

    static func decoder() -> JSONDecoder {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let value = try decoder.singleValueContainer().decode(String.self)
            return try Date(value, strategy: .iso8601.year().month().day()
                .time(includingFractionalSeconds: true))
        }
        return decoder
    }

    static func baseURL() throws -> URL {
        guard let value = Bundle.main.object(forInfoDictionaryKey: "PlugiAPIBaseURL") as? String,
              let parts = URLComponents(string: value),
              let scheme = parts.scheme?.lowercased(),
              let host = parts.host?.lowercased(),
              !host.isEmpty,
              parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil,
              let url = parts.url else {
            throw StationAPIError.missingConfiguration
        }
#if DEBUG
        if scheme == "http", host == "localhost" { return url }
#endif
        guard scheme == "https" else { throw StationAPIError.missingConfiguration }
        return url
    }
}

enum StationAPIError: Error {
    case missingConfiguration
    case invalidRequest
    case stationUnavailable
    case unexpectedResponse

    static func message(for error: Error) -> LocalizedStringKey {
        switch error {
        case StationAPIError.missingConfiguration: "The Plugi server URL is missing or invalid."
        case StationAPIError.invalidRequest: "The Plugi server could not use this request."
        case StationAPIError.stationUnavailable: "This station is no longer available."
        case is URLError: "Check your connection to Plugi and try again."
        default: "The Plugi server returned an unexpected response."
        }
    }
}

struct StationReference {
    let id: UUID
    let name: String
    let address: String
    let latitude: Double
    let longitude: Double

    init(id: UUID, name: String, address: String, latitude: Double, longitude: Double) {
        self.id = id
        self.name = name
        self.address = address
        self.latitude = latitude
        self.longitude = longitude
    }

    init(_ station: Station) {
        self.init(id: station.id, name: station.name, address: station.address,
                  latitude: station.latitude, longitude: station.longitude)
    }
}
