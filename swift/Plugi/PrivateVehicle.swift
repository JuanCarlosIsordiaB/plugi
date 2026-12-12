import SwiftUI

struct AccountAccess<Content: View>: View {
    @ObservedObject var session: AuthSession
    var onOpenSettings: (() -> Void)? = nil
    @ViewBuilder let content: Content

    var body: some View {
        if !session.isSignedIn {
            AuthView(session: session, onOpenSettings: onOpenSettings)
        } else if session.offersVehicleSetup {
            PrivateVehicleEditor(session: session, onboarding: true)
                .id(session.sessionID)
        } else {
            content.id(session.sessionID)
        }
    }
}

struct PrivateVehicle: Decodable {
    let make: String
    let model: String
    let plate: String?
    let vin: String?
}

private struct VehicleProfileReply: Decodable {
    let vehicle: PrivateVehicle?
}

private struct CatalogMake: Decodable {
    let name: String
    let models: [String]
}

private struct VehicleCatalog: Decodable {
    let makes: [CatalogMake]
}

private let vehiclePrivacyNotice: LocalizedStringKey = "These details are stored privately in your account. Saving this profile does not register your EV for driver contact. Manage driver contact registrations separately."

struct PrivateVehicleSection: View {
    @ObservedObject var session: AuthSession
    /// Reports the loaded or removed profile so the contact section can offer its identifier.
    let onLoad: (PrivateVehicle?) -> Void
    let onEdit: (PrivateVehicle?) -> Void
    @State private var profile: VehicleProfileReply?
    @State private var loadError: RequestMessage?
    @State private var attempt = 0
    @State private var confirmRemoval = false
    @StateObject private var removal = AccountAction()

    var body: some View {
        Section {
            Group {
                if let profile {
                    if let vehicle = profile.vehicle {
                        Label("\(vehicle.make) \(vehicle.model)", systemImage: "car.side")
                            .font(.headline)
                        if let plate = vehicle.plate { LabeledContent("Mexican plate", value: plate) }
                        if let vin = vehicle.vin { LabeledContent("VIN", value: vin) }
                    }
                    Button(profile.vehicle == nil ? "Add a private EV" : "Edit private EV") {
                        onEdit(profile.vehicle)
                    }
                    if profile.vehicle != nil {
                        Button("Remove private EV", role: .destructive) { confirmRemoval = true }
                            .confirmationDialog("Remove the EV from your private profile?", isPresented: $confirmRemoval, titleVisibility: .visible) {
                                Button("Remove private EV", role: .destructive) { remove() }
                            }
                    }
                    if let message = removal.error { ContactFeedback(text: message, isError: true) }
                } else if let loadError {
                    ContactFeedback(text: loadError, isError: true)
                    Button("Retry private EV") { attempt += 1 }
                } else {
                    ProgressView("Loading private EV…")
                }
            }
            .plugiRowStyle()
            .disabled(removal.pending)
            .privacySensitive()
        } header: {
            Text("Private EV profile")
        } footer: {
            Text(vehiclePrivacyNotice)
        }
        .task(id: attempt) {
            guard profile == nil else { return }
            loadError = nil
            do {
                let response: VehicleProfileReply = try await session.authorized("GET", "/account/vehicle")
                try Task.checkCancellation()
                profile = response
                onLoad(response.vehicle)
            } catch where !Task.isCancelled {
                loadError = authMessage(error)
            } catch { }
        }
    }

    private func remove() {
        removal.run {
            let _: APIEmpty = try await session.authorized("DELETE", "/account/vehicle")
            profile = VehicleProfileReply(vehicle: nil)
            onLoad(nil)
        }
    }
}

struct PrivateVehicleEditor: View {
    @ObservedObject var session: AuthSession
    let onboarding: Bool

    @Environment(\.dismiss) private var dismiss
    @StateObject private var action = AccountAction()
    @State private var make: String
    @State private var model: String
    @State private var identifierKind: VehicleIdentifier
    @State private var identifier: String
    @State private var choosingIdentifier = false
    @State private var manual = false
    @State private var catalog: VehicleCatalog?
    @State private var catalogError: LocalizedStringKey?
    @State private var attempt = 0

    init(session: AuthSession, initial: PrivateVehicle? = nil, onboarding: Bool = false) {
        self.session = session
        self.onboarding = onboarding
        _make = State(initialValue: initial?.make ?? "")
        _model = State(initialValue: initial?.model ?? "")
        _identifierKind = State(initialValue: initial?.vin == nil ? .plate : .vin)
        _identifier = State(initialValue: initial?.vin ?? initial?.plate ?? "")
    }

    var body: some View {
        Form {
            if choosingIdentifier { identifierStep } else { vehicleStep }
            if let message = action.error { ContactFeedback(text: message, isError: true).plugiRowStyle() }
        }
        .plugiFormStyle()
        .scrollDismissesKeyboard(.interactively)
        .navigationTitle(choosingIdentifier ? "Vehicle identifier" : "Choose your EV")
        .disabled(action.pending)
        .interactiveDismissDisabled(action.pending)
        .navigationBarBackButtonHidden(action.pending)
        .task(id: attempt) { await loadCatalog() }
        .onDisappear { action.cancel() }
    }

    @ViewBuilder
    private var vehicleStep: some View {
        Section {
            Group {
                if manual {
                    TextField("Make", text: $make)
                        .accessibilityLabel("Make")
                    TextField("Model", text: $model)
                        .accessibilityLabel("Model")
                    if trimmedMake.utf16.count > 80 || trimmedModel.utf16.count > 80 {
                        ContactFeedback(text: "Use up to 80 characters for each name.", isError: true)
                    }
                    Button("Choose from the catalog") { manual = false }
                } else {
                    if let catalog {
                        NavigationLink {
                            CatalogChoice(title: "Choose a make", values: catalog.makes.map(\.name)) { choice in
                                if make != choice {
                                    make = choice
                                    model = ""
                                }
                            }
                        } label: {
                            LabeledContent("Make") { Text(make.isEmpty ? "Choose" : "\(make)") }
                        }
                        let models = catalog.makes.first { $0.name == make }?.models ?? []
                        NavigationLink {
                            CatalogChoice(title: "Choose a model", values: models) { model = $0 }
                        } label: {
                            LabeledContent("Model") { Text(model.isEmpty ? "Choose" : "\(model)") }
                        }
                        .disabled(models.isEmpty)
                    } else if let catalogError {
                        ContactFeedback(text: catalogError, isError: true)
                        Button("Retry catalog") { attempt += 1 }
                    } else {
                        ProgressView("Loading EV catalog…")
                    }
                    Button("Enter make and model manually") { manual = true }
                }
            }
            .plugiRowStyle()
        } header: {
            Text("Make and model")
        } footer: {
            Text(vehiclePrivacyNotice)
        }

        Section {
            Button("Continue") {
                action.error = nil
                choosingIdentifier = true
            }
            .disabled(!validVehicle)
            .plugiRowStyle()

            if onboarding {
                Button("Skip vehicle setup") { session.finishVehicleSetup() }
                    .plugiRowStyle()
            }
        } footer: {
            if onboarding { Text("You can add or change your EV later in My vehicles.") }
        }
    }

    @ViewBuilder
    private var identifierStep: some View {
        Section {
            Group {
                Picker("Identifier", selection: $identifierKind) {
                    Text("Mexican plate").tag(VehicleIdentifier.plate)
                    Text("VIN").tag(VehicleIdentifier.vin)
                }
                .pickerStyle(.segmented)
                .onChange(of: identifierKind) { _, _ in
                    identifier = ""
                    action.error = nil
                }
                ContactIdentifierField(kind: identifierKind, value: $identifier)
            }
            .plugiRowStyle()
        } header: {
            Text("Optional identifier")
        } footer: {
            Text("\(Text(identifierKind.hint)) \(Text(vehiclePrivacyNotice))")
        }

        Section {
            Group {
                Button(action.pending ? "Saving…" : "Save vehicle") { save(includeIdentifier: true) }
                    .disabled(identifierKind.normalized(identifier) == nil)
                Button(onboarding ? "Skip identifier and save EV" : "Save without an identifier") {
                    save(includeIdentifier: false)
                }
                Button("Back to make and model") {
                    choosingIdentifier = false
                    action.error = nil
                }
            }
            .plugiRowStyle()
        }
    }

    private var trimmedMake: String { make.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var trimmedModel: String { model.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var validVehicle: Bool {
        (1...80).contains(trimmedMake.utf16.count) && (1...80).contains(trimmedModel.utf16.count)
    }

    private func loadCatalog() async {
        guard catalog == nil else { return }
        catalogError = nil
        do {
            let result: VehicleCatalog = try await APIClient().send("GET", "/vehicle-catalog", expected: [200])
            try Task.checkCancellation()
            catalog = result
            if !make.isEmpty, !result.makes.contains(where: { $0.name == make && $0.models.contains(model) }) {
                manual = true
            }
        } catch where !Task.isCancelled {
            catalogError = "The catalog is unavailable. Retry or enter your EV manually."
        } catch { }
    }

    private func save(includeIdentifier: Bool) {
        guard validVehicle else { return }
        var body = ["make": trimmedMake, "model": trimmedModel]
        if includeIdentifier {
            guard let normalized = identifierKind.normalized(identifier) else { return }
            body[identifierKind.rawValue] = normalized
        }
        action.run {
            let response: VehicleProfileReply = try await session.authorized("PUT", "/account/vehicle", body: body)
            try Task.checkCancellation()
            guard response.vehicle != nil else { throw APIError.invalidResponse }
            if onboarding { session.finishVehicleSetup() } else { dismiss() }
        }
    }
}

private struct CatalogChoice: View {
    let title: LocalizedStringKey
    let values: [String]
    let onSelect: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var search = ""

    private var matches: [String] {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        return query.isEmpty ? values : values.filter { $0.localizedStandardContains(query) }
    }

    var body: some View {
        List {
            ForEach(matches, id: \.self) { value in
                Button(value) {
                    onSelect(value)
                    dismiss()
                }
                .plugiRowStyle()
            }
            if matches.isEmpty { Text("No matches").foregroundStyle(MapPalette.muted).plugiRowStyle() }
        }
        .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search")
        .plugiFormStyle()
        .navigationTitle(title)
    }
}
