import SwiftUI

struct VehiclesView: View {
    @ObservedObject var session: AuthSession
    @State private var editingPrivateVehicle = false
    @State private var selectedPrivateVehicle: PrivateVehicle?
    @State private var privateProfileRevision = 0
    @State private var privateProfileLoaded = false
    @State private var privateVehicle: PrivateVehicle?
    @State private var offer: ContactIdentifier?
    @State private var vehicles: [ContactVehicle]?
    @State private var removal: ContactVehicle?
    @State private var plate = ""
    @State private var vin = ""
    @State private var reading = false
    @State private var saving = false
    @State private var loadError: RequestMessage?
    @State private var actionError: RequestMessage?
    @State private var notice: LocalizedStringKey?

    var body: some View {
        Form {
            CommunityPanel {
                Label("Your garage", systemImage: "car.side")
                    .font(.title2.bold())
                    .accessibilityAddTraits(.isHeader)
                Text("Save your EV privately or register a vehicle for charging messages.")
                    .font(.subheadline)
                    .foregroundStyle(MapPalette.muted)
            }
            .listRowInsets(EdgeInsets())
            .listRowBackground(Color.clear)
            .listRowSeparator(.hidden)

            PrivateVehicleSection(session: session, onLoad: { vehicle in
                privateVehicle = vehicle
                privateProfileLoaded = true
            }) { vehicle in
                selectedPrivateVehicle = vehicle
                editingPrivateVehicle = true
            }
            .id(privateProfileRevision)

            Section("Vehicles registered for driver contact") {
                Group {
                    if let vehicles {
                        if vehicles.isEmpty {
                            Label("You haven’t registered a vehicle yet.", systemImage: "car.side")
                                .foregroundStyle(MapPalette.muted)
                        }
                        ForEach(vehicles) { vehicle in
                            VStack(alignment: .leading, spacing: 6) {
                                Label(vehicle.title, systemImage: "car.side")
                                    .font(.headline)
                                    .foregroundStyle(MapPalette.green)
                                if !vehicle.jurisdiction.isEmpty { Text(vehicle.jurisdiction) }
                                if vehicle.plate != nil, let vin = vehicle.vin {
                                    Text(vinEnding(vin)).foregroundStyle(MapPalette.muted)
                                }
                                Button("Remove vehicle", role: .destructive) { removal = vehicle }
                                    .accessibilityLabel("Remove vehicle \(Text(vehicle.title))")
                            }
                            .font(.subheadline)
                            .padding(.vertical, 6)
                            .privacySensitive()
                        }
                        if let optIn {
                            VStack(alignment: .leading, spacing: 6) {
                                Text("Your private EV profile has \(Text(optIn.masked)).")
                                    .foregroundStyle(MapPalette.muted)
                                Button("Let drivers contact me about this EV") { offer = optIn }
                            }
                            .font(.subheadline)
                            .padding(.vertical, 6)
                            .privacySensitive()
                        }
                    } else if loadError == nil {
                        ProgressView("Loading vehicles…")
                    }
                    if let loadError {
                        ContactFeedback(text: loadError, isError: true)
                        Button("Retry") { Task { await load() } }
                    }
                }
                .plugiRowStyle()
            }
            .disabled(saving || reading)
            .alert("Let drivers contact you about this EV?", isPresented: Binding(get: { offer != nil }, set: { if !$0 { offer = nil } }), presenting: offer) { identifier in
                Button("Cancel", role: .cancel) {}
                Button("Allow contact") { Task { await add([identifier.kind.rawValue: identifier.value]) } }
            } message: { identifier in
                Text("\(Text(identifier.masked)) will be registered for driver contact. Other drivers who know it will be able to message you about charging. Your make and model stay private. Confirm only if you own this vehicle. You can remove it anytime under Vehicles registered for driver contact.")
            }
            Section {
                Group {
                    ContactIdentifierField(kind: .plate, value: $plate)
                    ContactIdentifierField(kind: .vin, value: $vin)
                        Button(saving ? "Saving…" : "Add vehicle", systemImage: "plus") { Task { await register() } }
                            .buttonStyle(AccountPrimaryButtonStyle())
                            .disabled(!formReady)
                }
                .plugiRowStyle()
            } header: {
                Text("Register for driver contact")
            } footer: {
                Text("A Mexican-issued plate or a VIN is enough; you can enter both. Register only a vehicle you own. Ownership is self-declared. Other drivers can contact you about charging using the identifier you register.")
            }
            .disabled(saving || reading)
            if let actionError { ContactFeedback(text: actionError, isError: true).plugiRowStyle() }
            if let notice { ContactFeedback(text: notice).plugiRowStyle() }
        }
        .navigationDestination(isPresented: $editingPrivateVehicle) {
            PrivateVehicleEditor(session: session, initial: selectedPrivateVehicle)
        }
        .onChange(of: editingPrivateVehicle) { _, editing in
            // A write may reach the server even when its response never reaches the editor.
            if !editing {
                privateProfileLoaded = false
                privateProfileRevision += 1
            }
        }
        .navigationTitle("My vehicles")
        .plugiFormStyle()
        .scrollDismissesKeyboard(.interactively)
        .task { await load() }
        .refreshable { await load() }
        .alert("Remove this vehicle?", isPresented: Binding(get: { removal != nil }, set: { if !$0 { removal = nil } }), presenting: removal) { vehicle in
            Button("Remove vehicle", role: .destructive) { Task { await remove(vehicle) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("Drivers will lose the option to contact you through this registration.")
        }
    }

    private func load() async {
        guard !reading, !saving else { return }
        reading = true
        defer { reading = false }
        loadError = nil
        do {
            let response: ContactVehicleList = try await session.authorized("GET", "/vehicles")
            vehicles = response.vehicles
        } catch {
            if !Task.isCancelled { loadError = authMessage(error) }
        }
    }

    /// Either identifier is enough, but a filled-in field must be valid.
    private var formReady: Bool {
        let plateValue = VehicleIdentifier.plate.normalized(plate)
        let vinValue = VehicleIdentifier.vin.normalized(vin)
        let plateInvalid = !plate.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && plateValue == nil
        let vinInvalid = !vin.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && vinValue == nil
        return (plateValue != nil || vinValue != nil) && !plateInvalid && !vinInvalid
    }

    /// Shown once both lists have loaded; nothing is registered from the private profile without confirmation.
    private var optIn: ContactIdentifier? {
        guard privateProfileLoaded, let vehicles else { return nil }
        return ContactIdentifier.optIn(from: privateVehicle, registered: vehicles)
    }

    private func register() async {
        guard formReady else { return }
        var body: [String: String] = [:]
        if let plateValue = VehicleIdentifier.plate.normalized(plate) { body["plate"] = plateValue }
        if let vinValue = VehicleIdentifier.vin.normalized(vin) { body["vin"] = vinValue }
        if await add(body) {
            plate = ""
            vin = ""
        }
    }

    /// Sends only the identifiers provided. Returns true when the registration was created.
    @discardableResult
    private func add(_ body: [String: String]) async -> Bool {
        guard !saving, !reading else { return false }
        saving = true
        actionError = nil
        notice = nil
        var added = false
        do {
            let vehicle: ContactVehicle = try await session.authorized("POST", "/vehicles", body: body)
            vehicles?.append(vehicle)
            notice = "Vehicle added."
            added = true
        } catch {
            actionError = authMessage(error)
        }
        saving = false
        if vehicles == nil, added { await load() }
        return added
    }

    private func remove(_ vehicle: ContactVehicle) async {
        guard !saving, !reading else { return }
        saving = true
        defer { saving = false }
        actionError = nil
        notice = nil
        do {
            let _: APIEmpty = try await session.authorized("DELETE", "/vehicles/\(vehicle.id.uuidString)")
            vehicles?.removeAll { $0.id == vehicle.id }
            notice = "Vehicle removed."
        } catch {
            actionError = authMessage(error)
        }
    }
}

private enum ContactRecipient {
    case vin(String)
    case plate(String, token: String, expires: Date)

    var description: LocalizedStringKey {
        switch self {
        case .vin(let vin): vinEnding(vin)
        case .plate(let plate, _, _): "Plate \(plate)"
        }
    }
}

struct DriverContactView: View {
    @ObservedObject var session: AuthSession
    var onViewMessages: (() -> Void)?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var method = VehicleIdentifier.plate
    @State private var identifier = ""
    @State private var recipient: ContactRecipient?
    @State private var draft: String?
    @State private var working = false
    @State private var accepted = false
    @State private var notice: LocalizedStringKey?
    @State private var failure: RequestMessage?
    @State private var action: Task<Void, Never>?
    @Environment(\.locale) private var locale

    private var messageDraft: Binding<String> {
        Binding(
            get: { draft ?? appString("Hello! How much longer will you be charging?", locale: locale) },
            set: { draft = $0 }
        )
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if accepted {
                    confirmationPanel.transition(.opacity)
                } else if let recipient {
                    messagePanel(recipient).transition(.opacity)
                } else {
                    lookupPanel.transition(.opacity)
                }
                if let notice { ContactFeedback(text: notice) }
                if let failure { ContactFeedback(text: failure, isError: true) }
            }
            .frame(maxWidth: 500)
            .padding(.horizontal, 20)
            .padding(.top, 12)
            .padding(.bottom, 28)
            .frame(maxWidth: .infinity)
        }
        .disabled(working)
        .navigationTitle("Contact a driver")
        .plugiFormStyle()
        .scrollDismissesKeyboard(.interactively)
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: accepted)
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: recipient != nil)
        .onDisappear { action?.cancel() }
    }

    private var lookupPanel: some View {
        CommunityPanel {
            panelTitle("Find a vehicle", icon: "bubble.left.and.text.bubble.right")
            let layout = dynamicTypeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(spacing: 8))
                : AnyLayout(HStackLayout(spacing: 8))
            layout {
                identifierChoice(.plate, title: "Plate", icon: "number")
                identifierChoice(.vin, title: "VIN", icon: "barcode")
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Look up by")
            .onChange(of: method) { _, _ in identifier = ""; clearFeedback() }
            ContactIdentifierField(kind: method, value: $identifier)
                .padding(.horizontal, 12)
                .frame(minHeight: 50)
                .background(MapPalette.paper, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(MapPalette.line))
                .onChange(of: identifier) { _, _ in clearFeedback() }
            Text(method == .plate
                 ? "Plate lookup supports Mexican plates. For other plates, use the VIN."
                 : method.hint)
                .font(.footnote)
                .foregroundStyle(MapPalette.muted)
            Button(working ? "Looking up…" : "Look up vehicle", systemImage: "magnifyingglass") {
                action = Task { await lookup() }
            }
            .buttonStyle(AccountPrimaryButtonStyle())
            .disabled(method.normalized(identifier) == nil)
        }
    }

    private func messagePanel(_ recipient: ContactRecipient) -> some View {
        CommunityPanel {
            panelTitle("Write a charging message", icon: "bubble.left")
            Text(recipient.description).font(.subheadline.weight(.semibold)).privacySensitive()
            VStack(alignment: .leading, spacing: 8) {
                ContactMessageField(label: "Message", value: messageDraft)
            }
            .padding(12)
            .background(MapPalette.paper, in: RoundedRectangle(cornerRadius: 12))
            Button(working ? "Submitting…" : "Send request", systemImage: "paperplane") {
                action = Task { await send(recipient) }
            }
            .buttonStyle(AccountPrimaryButtonStyle())
            .disabled(!ContactMessageField.valid(messageDraft.wrappedValue))
            Button("Choose another vehicle") { reset() }
                .frame(minHeight: 44)
        }
    }

    private var confirmationPanel: some View {
        CommunityPanel {
            panelTitle("Request accepted", icon: "checkmark.circle")
            Text("If the driver replies, the conversation will appear in Messages.")
                .foregroundStyle(MapPalette.muted)
            Group {
                if let onViewMessages {
                    Button("View messages", action: onViewMessages)
                } else {
                    NavigationLink("View messages") { InboxView(session: session) }
                }
            }
            .buttonStyle(AccountPrimaryButtonStyle())
            Button("Look up another vehicle") { reset() }
                .frame(minHeight: 44)
        }
    }

    private func panelTitle(_ title: LocalizedStringKey, icon: String) -> some View {
        Label(title, systemImage: icon)
            .font(.title2.bold())
            .accessibilityAddTraits(.isHeader)
    }

    private func identifierChoice(_ choice: VehicleIdentifier, title: LocalizedStringKey, icon: String) -> some View {
        let selected = choice == method
        return Button {
            method = choice
        } label: {
            Label(title, systemImage: icon)
                .font(.headline)
                .frame(maxWidth: .infinity, minHeight: 48)
                .padding(.horizontal, 8)
                .foregroundStyle(selected ? MapPalette.green : MapPalette.ink)
                .background(selected ? MapPalette.available : MapPalette.paper, in: RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(selected ? MapPalette.green : MapPalette.line))
                .contentShape(RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func clearFeedback() {
        notice = nil
        failure = nil
    }

    private func reset() {
        recipient = nil
        accepted = false
        identifier = ""
        draft = nil
        clearFeedback()
    }

    private func lookup() async {
        guard !working, let value = method.normalized(identifier) else { return }
        working = true
        defer { working = false }
        clearFeedback()
        let expiry = Date().addingTimeInterval(595)
        do {
            let match: ContactLookup = try await session.authorized("POST", "/vehicle-contact/lookup", body: [method.rawValue: value])
            guard match.registered else {
                notice = method == .plate
                    ? "No vehicle is available for contact with that plate. Check the plate or try the VIN."
                    : "No vehicle is available for contact with that VIN. Check it and try again."
                return
            }
            if method == .vin {
                recipient = .vin(value)
            } else if let token = match.contactToken, !token.isEmpty {
                recipient = .plate(value, token: token, expires: expiry)
            } else {
                failure = .localized("Plate lookup is temporarily unavailable. Try again or use the VIN.")
            }
        } catch {
            failure = authMessage(error)
        }
    }

    private func send(_ target: ContactRecipient) async {
        guard !working, ContactMessageField.valid(messageDraft.wrappedValue) else { return }
        clearFeedback()
        var payload = ["message": messageDraft.wrappedValue.trimmingCharacters(in: .whitespacesAndNewlines)]
        switch target {
        case .vin(let vin):
            payload["vin"] = vin
        case .plate(_, let token, let expires):
            guard expires > Date() else {
                recipient = nil
                notice = "This plate lookup expired. Look up the plate again to continue with your saved message."
                return
            }
            payload["contactToken"] = token
        }
        working = true
        defer { working = false }
        do {
            let response: ContactAcceptance = try await session.authorized("POST", "/vehicle-contact", body: payload)
            guard response.accepted else { throw APIError.invalidResponse }
            reset()
            accepted = true
        } catch {
            failure = authMessage(error)
        }
    }
}

struct CommunityPanel<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(MapPalette.surface, in: RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).strokeBorder(MapPalette.line).allowsHitTesting(false))
    }
}
