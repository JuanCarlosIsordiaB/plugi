import SwiftUI

/// A driver-contact registration. Plate fields are all nil or all set; at least one of vin and plate is set.
struct ContactVehicle: Decodable, Identifiable {
    let id: UUID
    let vin: String?
    let plate: String?
    let plateCountry: String?
    let plateRegion: String?

    /// The plate, or the VIN ending for VIN-only registrations.
    var title: LocalizedStringKey {
        if let plate { return "\(plate)" }
        if let vin { return vinEnding(vin) }
        return "Vehicle"
    }

    var jurisdiction: String {
        guard plate != nil else { return "" }
        return [plateRegion, plateCountry].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: ", ")
    }
}

func vinEnding(_ vin: String) -> LocalizedStringKey { "VIN ending in \(String(vin.suffix(4)))" }

/// A normalized identifier offered for one-tap driver contact registration.
struct ContactIdentifier: Equatable {
    let kind: VehicleIdentifier
    let value: String

    /// "Plate ABC•••" or "VIN ending in 1234" for confirmation copy.
    /// Shows at most half of a short plate so the mask never reveals the whole value.
    var masked: LocalizedStringKey { kind == .plate ? "Plate \(String(value.prefix(min(3, (value.count + 1) / 2))))•••" : vinEnding(value) }

    /// The private EV's identifier, or nil when it has none or a registration already uses the same normalized value.
    static func optIn(from vehicle: PrivateVehicle?, registered: [ContactVehicle]) -> ContactIdentifier? {
        guard let vehicle else { return nil }
        let kind: VehicleIdentifier
        let raw: String
        if let plate = vehicle.plate { kind = .plate; raw = plate }
        else if let vin = vehicle.vin { kind = .vin; raw = vin }
        else { return nil }
        guard let value = kind.normalized(raw) else { return nil }
        // Private plates are Mexican, so only Mexican registrations can make a plate offer redundant.
        let taken = registered.contains { item in
            if kind == .plate && item.plateCountry != "MX" { return false }
            guard let existing = kind == .plate ? item.plate : item.vin else { return false }
            return kind.normalized(existing) == value
        }
        return taken ? nil : ContactIdentifier(kind: kind, value: value)
    }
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

    var label: LocalizedStringKey { self == .plate ? "License plate" : "VIN" }

    var hint: LocalizedStringKey {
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
    let label: LocalizedStringKey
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
    let message: RequestMessage
    var isError: Bool

    init(text: LocalizedStringKey, isError: Bool = false) {
        self.init(text: .localized(text), isError: isError)
    }

    init(text: RequestMessage, isError: Bool = false) {
        message = text
        self.isError = isError
    }

    var body: some View {
        Label {
            RequestMessageText(message: message)
        } icon: {
            Image(systemName: isError ? "exclamationmark.circle" : "info.circle")
        }
        .font(.subheadline)
        .foregroundStyle(isError ? Color.red : MapPalette.green)
    }
}

func contactDate(_ raw: String) -> Date? {
    (try? Date(raw, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
        ?? (try? Date(raw, strategy: .iso8601))
}

func contactTimestamp(_ raw: String, locale: Locale) -> String {
    contactDate(raw)?.formatted(.dateTime.year().month(.abbreviated).day().hour().minute().locale(locale)) ?? raw
}
