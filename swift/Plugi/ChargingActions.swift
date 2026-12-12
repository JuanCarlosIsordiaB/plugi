import MapKit
import SwiftUI

struct ChargerReportView: View {
    @Environment(\.locale) private var locale
    @ObservedObject var session: AuthSession
    let stationID: UUID
    let charger: Charger
    let onSaved: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var status: ChargerStatus = .available
    @State private var duration = "30"
    @State private var busy = false
    @State private var feedback: RequestMessage?
    @State private var showSignIn = false
    @State private var photo: PreparedPhoto?
    @State private var uploadedPhotoID: UUID?
    @State private var capturing = false
    @State private var uploadProgress: Double?
    @State private var showTerms = false
    @State private var completion: LocalizedStringKey?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                chargerCard
                if let completion {
                    ContactFeedback(text: completion)
                    Button("Done") {
                        onSaved()
                        dismiss()
                    }
                    .buttonStyle(AccountPrimaryButtonStyle())
                } else {
                    statusSection
                    if status == .occupied {
                        durationSection
                            .transition(.move(edge: .top).combined(with: .opacity))
                    }
                    photoSection
                    if let feedback {
                        ContactFeedback(text: feedback, isError: true)
                            .padding(.horizontal, 2)
                    }
                    submitButton
                }
            }
            .padding(16)
            .frame(maxWidth: 500)
            .frame(maxWidth: .infinity)
        }
        .animation(.easeInOut(duration: 0.22), value: status)
        .background(MapPalette.paper)
        .foregroundStyle(MapPalette.ink)
        .navigationTitle("Report charger status")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showSignIn, onDismiss: { session.finishVehicleSetup() }) {
            NavigationStack {
                AccountAccess(session: session) { EmptyView() }
            }
            .onChange(of: session.isSignedIn && !session.offersVehicleSetup) { _, finished in
                if finished { showSignIn = false }
            }
        }
        .fullScreenCover(isPresented: $capturing) {
            PhotoCaptureView(onUse: { prepared in
                photo = prepared
                uploadedPhotoID = nil
                capturing = false
            }, onCancel: { capturing = false })
        }
        .sheet(isPresented: $showTerms) {
            PhotoTermsSheet {
                try await ChargerPhotoAPI.acceptTerms(session: session)
                Task { await submit() }
            }
        }
    }

    private var photoSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Photo (optional)")
                .font(.headline)
            if let photo {
                HStack(spacing: 12) {
                    Image(uiImage: photo.preview)
                        .resizable()
                        .scaledToFill()
                        .frame(width: 72, height: 72)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                        .accessibilityLabel("Selected charger photo")
                    VStack(alignment: .leading, spacing: 6) {
                        Text(uploadedPhotoID == nil ? "Photo ready to share" : "Photo uploaded")
                            .font(.subheadline.weight(.semibold))
                        HStack(spacing: 14) {
                            Button("Retake") { openCamera() }
                            Button("Remove", role: .destructive) {
                                self.photo = nil
                                uploadedPhotoID = nil
                            }
                        }
                        .font(.subheadline.weight(.semibold))
                        .disabled(busy)
                    }
                    Spacer(minLength: 0)
                }
                .padding(12)
                .background(MapPalette.surface, in: RoundedRectangle(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(MapPalette.line))
            } else {
                Button { openCamera() } label: {
                    HStack(spacing: 12) {
                        Image(systemName: "camera.fill")
                            .font(.title3.weight(.semibold))
                            .foregroundStyle(MapPalette.green)
                            .frame(width: 44, height: 44)
                            .background(MapPalette.lime, in: RoundedRectangle(cornerRadius: 12))
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Add photo")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(MapPalette.ink)
                            Text("Show other drivers what this charger looks like.")
                                .font(.caption)
                                .foregroundStyle(MapPalette.muted)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(12)
                    .background(MapPalette.surface, in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14)
                        .strokeBorder(MapPalette.line, style: StrokeStyle(lineWidth: 1.5, dash: [6, 4])))
                    .contentShape(RoundedRectangle(cornerRadius: 14))
                }
                .buttonStyle(.plain)
                .disabled(busy)
            }
        }
    }

    private func openCamera() {
        if session.isSignedIn { capturing = true } else { showSignIn = true }
    }

    private var chargerCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(charger.label)
                .font(.headline)
            Text(charger.connectors(locale: locale))
                .font(.subheadline)
                .foregroundStyle(MapPalette.muted)
            MapStatusChip(title: charger.status.title, status: charger.status)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(MapPalette.surface, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(MapPalette.line))
    }

    private var statusSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("New status")
                .font(.headline)
            HStack(spacing: 10) {
                ForEach([ChargerStatus.available, .occupied, .outOfService], id: \.self) { option in
                    ReportStatusCard(option: option, isSelected: status == option) {
                        status = option
                    }
                }
            }
        }
    }

    private let durationOptions: [(Int, LocalizedStringKey)] = [(15, "15 min"), (30, "30 min"), (60, "1 hr"), (120, "2 hr")]

    private var durationSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Estimated time remaining")
                .font(.headline)
            HStack(spacing: 8) {
                ForEach(durationOptions, id: \.0) { minutes, label in
                    let selected = duration == String(minutes)
                    Button(label) { duration = String(minutes) }
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(selected ? MapPalette.green : MapPalette.muted)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(selected ? MapPalette.available : MapPalette.wash, in: Capsule())
                        .overlay(Capsule().strokeBorder(selected ? MapPalette.green : MapPalette.line))
                        .buttonStyle(.plain)
                        .animation(.easeInOut(duration: 0.15), value: selected)
                }
                Spacer(minLength: 0)
            }
            HStack(spacing: 10) {
                TextField("Minutes", text: $duration)
                    .keyboardType(.numberPad)
                    .padding(.horizontal, 12)
                    .frame(height: 44)
                    .background(MapPalette.surface, in: RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(MapPalette.line))
                Text("min")
                    .font(.subheadline)
                    .foregroundStyle(MapPalette.muted)
            }
        }
    }

    private var submitButton: some View {
        Button {
            Task { await submit() }
        } label: {
            HStack(spacing: 8) {
                if busy { ProgressView().tint(.white).scaleEffect(0.85) }
                Text(submitLabel)
            }
            .font(.body.weight(.semibold))
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity)
            .frame(height: 52)
            .background(busy ? MapPalette.muted : MapPalette.green, in: RoundedRectangle(cornerRadius: 14))
            .animation(.easeInOut(duration: 0.15), value: busy)
        }
        .buttonStyle(.plain)
        .disabled(busy)
    }

    private var submitLabel: LocalizedStringKey {
        guard busy else { return "Submit report" }
        guard let uploadProgress else { return "Submitting…" }
        return uploadProgress < 1 ? "Uploading photo… \(Int(uploadProgress * 100))%" : "Checking photo…"
    }

    private func submit() async {
        guard !busy else { return }
        let minutes = status == .occupied ? Int(duration) : nil
        if status == .occupied && !(1...720).contains(minutes ?? 0) {
            feedback = .localized("Enter a duration from 1 to 720 minutes.")
            return
        }
        guard session.isSignedIn else {
            showSignIn = true
            return
        }
        busy = true
        feedback = nil
        defer { busy = false }
        var heldForReview = false
        do {
            if let photo, uploadedPhotoID == nil {
                uploadProgress = 0
                defer { uploadProgress = nil }
                let uploaded = try await ChargerPhotoAPI.upload(photo.jpeg, session: session, station: stationID,
                                                                charger: charger.id) { uploadProgress = $0 }
                if uploaded.status == "blocked" {
                    self.photo = nil
                    feedback = .localized("This photo did not pass our content check, so it will not be shown. Submit again to send your report without it.")
                    return
                }
                uploadedPhotoID = uploaded.id
                heldForReview = uploaded.status != "published"
            }
            let path = "stations/\(stationID.uuidString.lowercased())/chargers/\(charger.id.uuidString.lowercased())/reports"
            let input = ReportInput(status: status.rawValue, durationMinutes: minutes,
                                    photoId: photo == nil ? nil : uploadedPhotoID?.uuidString.lowercased())
            let _: APIEmpty = try await session.authorized("POST", path, body: input)
            if heldForReview {
                completion = "Report submitted. Your photo is waiting for review and appears for others after it is approved."
            } else {
                onSaved()
                dismiss()
            }
        } catch let error as PhotoUploadError where error.termsRequired {
            feedback = authMessage(error)
            showTerms = true
        } catch {
            feedback = authMessage(error)
        }
    }
}

private struct ReportStatusCard: View {
    let option: ChargerStatus
    let isSelected: Bool
    let action: () -> Void

    private var colors: (ink: Color, fill: Color, border: Color) {
        guard isSelected else {
            return (MapPalette.muted, MapPalette.wash, MapPalette.line)
        }
        switch option {
        case .available: return (MapPalette.green, MapPalette.available, MapPalette.green)
        case .occupied: return (MapPalette.occupiedText, MapPalette.occupied, MapPalette.occupiedText)
        default: return (MapPalette.failureText, MapPalette.failure, MapPalette.failureText)
        }
    }

    var body: some View {
        Button(action: action) {
            VStack(spacing: 8) {
                Image(systemName: option.symbol)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(colors.ink)
                    .frame(height: 24)
                Text(option.title)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(colors.ink)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .minimumScaleFactor(0.85)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 14)
            .background(colors.fill, in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(
                colors.border, lineWidth: isSelected ? 2 : 1
            ))
            .animation(.easeInOut(duration: 0.15), value: isSelected)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

private struct ReportInput: Encodable {
    let status: String
    let durationMinutes: Int?
    let photoId: String?
}

struct ProposalsView: View {
    @Environment(\.locale) private var locale
    @ObservedObject var session: AuthSession
    @State private var proposals: [ProposalRecord]?
    @State private var feedback: RequestMessage?

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                NavigationLink {
                    NewProposalView(session: session) { await load() }
                } label: {
                    Label("Propose a station", systemImage: "mappin.and.ellipse")
                }
                .buttonStyle(AccountPrimaryButtonStyle())
                proposalRows
            }
            .frame(maxWidth: 500)
            .padding(.horizontal, 20)
            .padding(.top, 12)
            .padding(.bottom, 28)
            .frame(maxWidth: .infinity)
        }
        .plugiFormStyle()
        .navigationTitle("My proposals")
        .task { await load() }
        .refreshable { await load() }
    }

    private var proposalRows: some View {
        Group {
            if let feedback {
                CommunityPanel {
                    ContactFeedback(text: feedback, isError: true)
                    Button("Retry") { Task { await load() } }
                        .frame(minHeight: 44)
                }
            } else if let proposals {
                if proposals.isEmpty {
                    CommunityPanel {
                        Label("No station proposals yet.", systemImage: "list.bullet.rectangle")
                            .font(.headline)
                            .foregroundStyle(MapPalette.muted)
                    }
                }
                ForEach(proposals) { proposal in
                    NavigationLink {
                        Form {
                            Section(proposal.station.name) {
                                Group {
                                    Text(proposal.station.address)
                                    LabeledContent("Review status") { Text(proposal.statusLabel) }
                                    LabeledContent("Submitted", value: proposal.dateLabel(proposal.createdAt, locale: locale))
                                    if let reviewed = proposal.reviewedAt {
                                        LabeledContent("Reviewed", value: proposal.dateLabel(reviewed, locale: locale))
                                    }
                                    LabeledContent("Coordinates", value: "\(proposal.station.latitude), \(proposal.station.longitude)")
                                    if proposal.status == "approved", let stationID = proposal.stationId {
                                        NavigationLink("View published station") {
                                            PublishedStationView(session: session, station: StationReference(
                                                id: stationID, name: proposal.station.name, address: proposal.station.address,
                                                latitude: proposal.station.latitude, longitude: proposal.station.longitude
                                            ))
                                        }
                                    }
                                }
                                .plugiRowStyle()
                            }
                            Section("Chargers") {
                                ForEach(Array(proposal.station.chargers.enumerated()), id: \.offset) { _, charger in
                                    VStack(alignment: .leading) {
                                        Text(charger.label).font(.headline)
                                        Text(charger.connectorTypes.map { Charger.connectorLabel($0, locale: locale) }.joined(separator: ", "))
                                            .font(.subheadline)
                                            .foregroundStyle(MapPalette.muted)
                                    }
                                    .plugiRowStyle()
                                }
                            }
                        }
                        .plugiFormStyle()
                        .navigationTitle("Proposal details")
                    } label: {
                        proposalLabel(proposal)
                    }
                    .buttonStyle(.plain)
                }
            } else {
                CommunityPanel {
                    ProgressView("Loading proposals…")
                }
            }
        }
    }

    private func proposalLabel(_ proposal: ProposalRecord) -> some View {
        let status: (icon: String, ink: Color, fill: Color) = switch proposal.status {
        case "approved": ("checkmark.circle", MapPalette.green, MapPalette.available)
        case "rejected": ("xmark.circle", MapPalette.failureText, MapPalette.failure)
        default: ("clock", MapPalette.occupiedText, MapPalette.occupied)
        }
        return CommunityPanel {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 8) {
                    Text(proposal.station.name)
                        .font(.headline)
                    Label(proposal.statusLabel, systemImage: status.icon)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(status.ink)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(status.fill, in: Capsule())
                    Text("Submitted \(proposal.dateLabel(proposal.createdAt, locale: locale))")
                        .font(.caption)
                        .foregroundStyle(MapPalette.muted)
                }
                Spacer(minLength: 4)
                Image(systemName: "chevron.forward")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(MapPalette.muted)
                    .accessibilityHidden(true)
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private func load() async {
        do {
            proposals = try await session.authorized("GET", "station-proposals")
            feedback = nil
        } catch {
            if !Task.isCancelled { feedback = authMessage(error) }
        }
    }
}

private struct PublishedStationView: View {
    @ObservedObject var session: AuthSession
    let station: StationReference
    @Environment(\.dismiss) private var dismiss
    @State private var reportingCharger: Charger?
    @State private var revision = 0

    var body: some View {
        StationDetailView(station: station, api: StationAPI(), refreshRevision: revision,
                          onBack: { dismiss() }, onReport: { _, charger in reportingCharger = charger })
            .navigationBarBackButtonHidden()
            .sheet(item: $reportingCharger) { charger in
                NavigationStack {
                    ChargerReportView(session: session, stationID: station.id, charger: charger) { revision += 1 }
                }
            }
    }
}

struct NewProposalView: View {
    @Environment(\.locale) private var locale
    @ObservedObject var session: AuthSession
    var onSaved: () async -> Void = {}

    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var address = ""
    @State private var latitude = ""
    @State private var longitude = ""
    @State private var chargers: [ChargerDraft] = []
    @State private var catalog: [ProposalConnector] = []
    @State private var catalogError: RequestMessage?
    @State private var mapOpen = false
    @State private var busy = false
    @State private var saved = false
    @State private var feedback: RequestMessage?

    var body: some View {
        Form {
            if saved {
                Section {
                    Group {
                        Label("Proposal submitted for review", systemImage: "checkmark.circle")
                            .foregroundStyle(MapPalette.green)
                        Button("Done") { dismiss() }
                            .font(.body.weight(.semibold))
                    }
                    .plugiRowStyle()
                }
            } else {
                Section("Station") {
                    Group {
                        TextField("Station name", text: $name)
                        TextField("Address", text: $address)
                        TextField("Latitude", text: $latitude).keyboardType(.numbersAndPunctuation)
                        TextField("Longitude", text: $longitude).keyboardType(.numbersAndPunctuation)
                        Button("Choose location on map", systemImage: "map") { mapOpen = true }
                    }
                    .plugiRowStyle()
                }
                chargerSections
                if let feedback { ContactFeedback(text: feedback, isError: true).plugiRowStyle() }
                Button(busy ? "Submitting…" : "Submit proposal") { Task { await submit() } }
                    .font(.body.weight(.semibold))
                    .disabled(busy || catalog.isEmpty)
                    .plugiRowStyle()
            }
        }
        .plugiFormStyle()
        .navigationTitle("Propose a station")
        .onAppear {
            if chargers.isEmpty { addCharger() }
        }
        .task { await loadCatalog() }
        .sheet(isPresented: $mapOpen) {
            ProposalLocationView(latitude: $latitude, longitude: $longitude)
        }
    }

    private var chargerSections: some View {
        Group {
            if let catalogError {
                Section("Connector types") {
                    ContactFeedback(text: catalogError, isError: true).plugiRowStyle()
                    Button("Retry") { Task { await loadCatalog() } }.plugiRowStyle()
                }
            } else if catalog.isEmpty {
                ProgressView("Loading connector types…").plugiRowStyle()
            }
            ForEach($chargers) { $charger in
                Section {
                    Group {
                        TextField("Charger label", text: $charger.label)
                        NavigationLink("Connector types (\(charger.connectorTypes.count))") {
                            List(catalog) { connector in
                                Toggle(Charger.connectorLabel(connector.id, locale: locale, fallback: connector.label), isOn: Binding(
                                    get: { charger.connectorTypes.contains(connector.id) },
                                    set: { selected in
                                        if selected { charger.connectorTypes.insert(connector.id) }
                                        else { charger.connectorTypes.remove(connector.id) }
                                    }
                                ))
                                .plugiRowStyle()
                            }
                            .listStyle(.insetGrouped)
                            .plugiFormStyle()
                            .navigationTitle("Connector types")
                        }
                        TextField("Charger latitude (optional)", text: $charger.latitude).keyboardType(.numbersAndPunctuation)
                        TextField("Charger longitude (optional)", text: $charger.longitude).keyboardType(.numbersAndPunctuation)
                        if chargers.count > 1 {
                            Button("Remove charger", role: .destructive) {
                                chargers.removeAll { $0.id == charger.id }
                            }
                        }
                    }
                    .plugiRowStyle()
                } header: {
                    Text(charger.label.isEmpty ? "Charger" : "\(charger.label)")
                }
            }
            Button("Add charger", systemImage: "plus") {
                addCharger()
            }
            .disabled(chargers.count >= 32)
            .plugiRowStyle()
        }
    }

    private func addCharger() {
        chargers.append(ChargerDraft(label: appString("Charger \(chargers.count + 1)", locale: locale)))
    }

    private func loadCatalog() async {
        do {
            catalog = try await APIClient().send("GET", "connector-types", expected: [200])
            catalogError = catalog.isEmpty ? .localized("No connector types available.") : nil
        } catch {
            if !Task.isCancelled { catalogError = authMessage(error) }
        }
    }

    private func submit() async {
        let stationName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let stationAddress = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard (1...120).contains(stationName.utf16.count), (1...300).contains(stationAddress.utf16.count),
              let lat = Double(latitude), (-90...90).contains(lat),
              let lon = Double(longitude), (-180...180).contains(lon) else {
            feedback = .localized("Enter a station name, address, and valid coordinates.")
            return
        }
        var entries: [ProposalCharger] = []
        for charger in chargers {
            let label = charger.label.trimmingCharacters(in: .whitespacesAndNewlines)
            let lat = Double(charger.latitude)
            let lon = Double(charger.longitude)
            let noCoordinates = charger.latitude.isEmpty && charger.longitude.isEmpty
            guard (1...80).contains(label.utf16.count), (1...16).contains(charger.connectorTypes.count),
                  noCoordinates || (lat.map { (-90...90).contains($0) } == true &&
                                    lon.map { (-180...180).contains($0) } == true) else {
                feedback = .localized("Enter a label and connector types for each charger. Provide both coordinates if you set a charger location.")
                return
            }
            entries.append(ProposalCharger(label: label, connectorTypes: charger.connectorTypes.sorted(), latitude: lat, longitude: lon))
        }
        busy = true
        feedback = nil
        defer { busy = false }
        do {
            let input = ProposalStation(name: stationName, address: stationAddress, latitude: lat, longitude: lon, chargers: entries)
            let _: ProposalRecord = try await session.authorized("POST", "station-proposals", body: input)
            saved = true
            await onSaved()
        } catch {
            feedback = authMessage(error)
        }
    }
}

private struct ProposalLocationView: View {
    @Binding var latitude: String
    @Binding var longitude: String
    @Environment(\.dismiss) private var dismiss
    @State private var selected: CLLocationCoordinate2D?

    private var initial: CLLocationCoordinate2D {
        let fallback = CLLocationCoordinate2D(latitude: 22.15, longitude: -100.97)
        guard let latitude = Double(latitude), latitude.isFinite,
              let longitude = Double(longitude), longitude.isFinite else { return fallback }
        let coordinate = CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
        return CLLocationCoordinate2DIsValid(coordinate) ? coordinate : fallback
    }

    var body: some View {
        NavigationStack {
            MapReader { proxy in
                Map(initialPosition: .region(MKCoordinateRegion(center: initial, latitudinalMeters: 12_000, longitudinalMeters: 12_000))) {
                    if let selected { Marker("Station location", coordinate: selected) }
                }
                .onTapGesture { point in selected = proxy.convert(point, from: .local) }
                .safeAreaInset(edge: .bottom) {
                    Text("Tap the map to choose a location.").frame(maxWidth: .infinity).padding().background(.regularMaterial)
                }
            }
            .navigationTitle("Station location")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Use location") {
                        guard let selected else { return }
                        latitude = String(selected.latitude)
                        longitude = String(selected.longitude)
                        dismiss()
                    }.disabled(selected == nil)
                }
            }
        }
        .tint(MapPalette.green)
    }
}

private struct ChargerDraft: Identifiable {
    let id = UUID()
    var label: String
    var connectorTypes: Set<String> = []
    var latitude = ""
    var longitude = ""
}

private struct ProposalConnector: Identifiable, Decodable {
    let id: String
    let label: String
}

private struct ProposalRecord: Identifiable, Decodable {
    let id: UUID
    let status: String
    let station: ProposalStation
    let stationId: UUID?
    let createdAt: String
    let reviewedAt: String?

    var statusLabel: LocalizedStringKey {
        switch status {
        case "pending": "Pending review"
        case "approved": "Approved"
        case "rejected": "Rejected"
        default: "\(status.capitalized)"
        }
    }

    func dateLabel(_ value: String, locale: Locale) -> String {
        let format = Date.ISO8601FormatStyle.iso8601.year().month().day().time(includingFractionalSeconds: true)
        guard let date = try? Date(value, strategy: format) else { return value }
        return date.formatted(.dateTime.year().month(.abbreviated).day().hour().minute().locale(locale))
    }
}

private struct ProposalStation: Codable {
    let name: String
    let address: String
    let latitude: Double
    let longitude: Double
    let chargers: [ProposalCharger]
}

private struct ProposalCharger: Codable {
    let label: String
    let connectorTypes: [String]
    let latitude: Double?
    let longitude: Double?
}

#Preview("Report – Available") {
    NavigationStack {
        ChargerReportView(
            session: AuthSession(),
            stationID: UUID(),
            charger: Charger(
                id: UUID(),
                label: "Charger A",
                connectorTypes: ["ccs1", "nacs"],
                status: .available,
                latestReportAt: nil,
                occupiedUntil: nil,
                latitude: nil,
                longitude: nil,
                availableByTimer: false
            ),
            onSaved: {}
        )
    }
    .tint(MapPalette.green)
}

#Preview("Report – Occupied") {
    NavigationStack {
        ChargerReportView(
            session: AuthSession(),
            stationID: UUID(),
            charger: Charger(
                id: UUID(),
                label: "Charger B",
                connectorTypes: ["type_2", "ccs2"],
                status: .occupied,
                latestReportAt: nil,
                occupiedUntil: nil,
                latitude: nil,
                longitude: nil,
                availableByTimer: false
            ),
            onSaved: {}
        )
    }
    .tint(MapPalette.green)
}
