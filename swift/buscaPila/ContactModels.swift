import SwiftUI

struct ContactVehicle: Decodable, Identifiable {
    let id: UUID
    let vin: String
    let plate: String
    let plateCountry: String
    let plateRegion: String
}

struct ContactVehicleList: Decodable { let vehicles: [ContactVehicle] }
struct ContactLookup: Decodable { let registered: Bool; let contactToken: String? }
struct ContactAcceptance: Decodable { let accepted: Bool }
struct ContactConversation: Decodable, Identifiable {
    let id: UUID
    let updatedAt: String
    let latestMessage: ContactMessagePreview?
}
struct ContactMessagePreview: Decodable {
    let body: String
    let mine: Bool
}
struct ContactInbox: Decodable { let conversations: [ContactConversation] }
struct ContactMessage: Decodable, Identifiable {
    let id: UUID
    let body: String
    let mine: Bool
    let createdAt: String
}
struct ContactThread: Decodable { let id: UUID; let messages: [ContactMessage] }

enum VehicleIdentifier: String, CaseIterable {
    case plate, vin

    var label: String { self == .plate ? "License plate" : "VIN" }

    var hint: String {
        self == .plate
            ? "Use 1 to 12 letters or numbers. Spaces and hyphens are allowed."
            : "Enter the 17-character VIN. The letters I, O and Q are excluded."
    }

    func normalized(_ input: String) -> String? {
        let raw = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard raw.utf16.count <= 48,
              raw.range(of: #"^[a-zA-Z0-9 -]+$"#, options: .regularExpression) != nil else { return nil }
        let value = raw.uppercased().replacingOccurrences(of: " ", with: "").replacingOccurrences(of: "-", with: "")
        let pattern = self == .plate ? #"^[A-Z0-9]{1,12}$"# : #"^[A-HJ-NPR-Z0-9]{17}$"#
        return value.range(of: pattern, options: .regularExpression) == nil ? nil : value
    }
}

struct ContactIdentifierField: View {
    let kind: VehicleIdentifier
    @Binding var value: String
    var body: some View {
        TextField(kind.label, text: $value)
            .accessibilityLabel(kind.label)
            .textInputAutocapitalization(.characters)
            .keyboardType(.asciiCapable)
            .autocorrectionDisabled()
            .privacySensitive()
    }
}

struct ContactMessageField: View {
    let label: String
    @Binding var value: String
    var body: some View {
        TextField(label, text: $value)
            .accessibilityLabel(label)
            .privacySensitive()
        Text("\(value.utf16.count)/500 · Plain text, without links.")
            .font(.caption)
            .foregroundStyle(value.utf16.count > 500 ? Color.red : .secondary)
    }

    static func valid(_ value: String) -> Bool {
        !value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && value.utf16.count <= 500
    }
}

struct ContactFeedback: View {
    let text: String
    var isError = false

    var body: some View {
        Label(text, systemImage: isError ? "exclamationmark.circle" : "info.circle")
            .font(.subheadline)
            .foregroundStyle(isError ? Color.red : MapPalette.green)
    }
}

func contactDate(_ raw: String) -> Date? {
    (try? Date(raw, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
        ?? (try? Date(raw, strategy: .iso8601))
}

func contactTimestamp(_ raw: String) -> String {
    contactDate(raw)?.formatted(date: .abbreviated, time: .shortened) ?? raw
}
