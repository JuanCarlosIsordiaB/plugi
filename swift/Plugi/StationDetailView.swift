import MapKit
import SwiftUI

struct StationDetailView: View {
    let station: StationReference
    let api: StationAPI
    let refreshRevision: Int
    let onBack: () -> Void
    let onReport: ((UUID, Charger) -> Void)?

    @EnvironmentObject private var favorites: FavoritesStore
    @EnvironmentObject private var session: AuthSession
    @Environment(\.locale) private var locale
    @Environment(\.scenePhase) private var scenePhase
    @State private var detail: StationDetail?
    @State private var error: LocalizedStringKey?
    @State private var revision = 0
    @State private var pinSelection: UUID?
    @State private var receivedAt = ContinuousClock.now
    @State private var refreshAfter: TimeInterval?
    @State private var showAuth = false
    @State private var favoriteError: LocalizedStringKey?
    @State private var storySubject: PhotoSubject?
    @State private var captureSubject: PhotoSubject?
    @AccessibilityFocusState private var titleFocused: Bool

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Button("Back to station list", systemImage: "chevron.left", action: onBack)
                    .font(.subheadline.weight(.semibold))
                    .frame(minHeight: 44)

                Spacer()

                Button("Refresh chargers", systemImage: "arrow.clockwise") { revision += 1 }
                    .labelStyle(.iconOnly)
                    .frame(minWidth: 44, minHeight: 44)

                favoriteButton
            }
            .padding(.horizontal, 16)
            .background(MapPalette.paper)
            Rectangle()
                .fill(MapPalette.line)
                .frame(height: 0.5)

            ScrollViewReader { scroll in
                ScrollView {
                    VStack(alignment: .leading, spacing: 20) {
                        stationHeading
                        chargerMap

                        VStack(alignment: .leading, spacing: 4) {
                            HStack {
                                Text("Chargers")
                                    .font(.title3.bold())
                                    .accessibilityAddTraits(.isHeader)
                                Spacer()
                                if let detail {
                                    MapStatusChip(title: detail.counts.availabilityLabel, status: detail.counts.markerStatus)
                                }
                            }
                            if let detail {
                                Text("Status checked \(detail.statusAsOf.formatted(.dateTime.year().month(.abbreviated).day().hour().minute().locale(locale)))")
                                    .font(.caption)
                                    .foregroundStyle(MapPalette.muted)
                            }
                        }

                        if let error { mapError(error) { revision += 1 } }
                        if let favoriteError { mapError(favoriteError) }
                        if let detail {
                            chargerList(detail)
                        } else if error == nil {
                            ProgressView("Loading chargers…")
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 20)
                        }
                    }
                    .padding(16)
                    .frame(maxWidth: 700)
                    .frame(maxWidth: .infinity)
                }
                .onChange(of: pinSelection) { _, id in
                    if let id { scroll.scrollTo(id, anchor: .center) }
                }
            }
        }
        .background(MapPalette.paper)
        .sheet(isPresented: $showAuth) {
            NavigationStack {
                AuthView(session: session)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Close") { showAuth = false }
                        }
                    }
            }
            .tint(MapPalette.green)
        }
        .fullScreenCover(item: $storySubject) { subject in
            PhotoStoryViewer(session: session, subject: subject) { changed in
                storySubject = nil
                if changed { revision += 1 }
            }
        }
        .fullScreenCover(item: $captureSubject) { subject in
            AddPhotoFlow(session: session, subject: subject) { changed in
                captureSubject = nil
                if changed { revision += 1 }
            }
        }
        .task(id: DetailsRequest(revision: revision, refreshRevision: refreshRevision, signedIn: session.isSignedIn)) {
            await loadChargers()
        }
        .task(id: refreshAfter) {
            guard let refreshAfter else { return }
            do {
                try await Task.sleep(for: .seconds(refreshAfter))
                revision += 1
            } catch {}
        }
        .onAppear { titleFocused = true }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { revision += 1 }
        }
    }

    private var stationHeading: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 12) {
                if let detail, let count = detail.photoCount, count > 0 {
                    PhotoRing(thumbnail: detail.latestPhotoThumbnailUrl, count: count, label: detail.name) {
                        storySubject = stationSubject
                    }
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text(detail?.name ?? station.name)
                        .font(.title2.bold())
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityFocused($titleFocused)
                    Text(detail?.address ?? station.address)
                        .font(.subheadline)
                        .foregroundStyle(MapPalette.muted)
                }
            }
            if let counts = detail?.counts {
                availabilitySummary(counts)
                addPhotoButton(stationSubject)
            }
        }
    }

    private var stationSubject: PhotoSubject {
        PhotoSubject(stationID: station.id, chargerID: nil, label: detail?.name ?? station.name)
    }

    private func photoSubject(_ charger: Charger) -> PhotoSubject {
        PhotoSubject(stationID: station.id, chargerID: charger.id, label: charger.label)
    }

    private func addPhotoButton(_ subject: PhotoSubject) -> some View {
        Button {
            if session.isSignedIn { captureSubject = subject } else { showAuth = true }
        } label: {
            Label("Add photo", systemImage: "camera")
                .lineLimit(1)
                .fixedSize()
        }
        .font(.caption.weight(.semibold))
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(MapPalette.wash, in: Capsule())
        .accessibilityLabel("Add photo of \(subject.label)")
    }

    private func availabilitySummary(_ counts: ChargerCounts) -> some View {
        HStack(spacing: 6) {
            if counts.available > 0 {
                summaryPill(counts.available == 1 ? "1 available" : "\(counts.available) available", ink: MapPalette.green, fill: MapPalette.available)
            }
            if counts.occupied > 0 {
                summaryPill(counts.occupied == 1 ? "1 occupied" : "\(counts.occupied) occupied", ink: MapPalette.occupiedText, fill: MapPalette.occupied)
            }
            if counts.outOfService > 0 {
                summaryPill("Out of service", ink: MapPalette.failureText, fill: MapPalette.failure)
            }
            if counts.unreported > 0, counts.total == counts.unreported {
                summaryPill("No reports", ink: MapPalette.muted, fill: MapPalette.wash)
            }
            Spacer(minLength: 0)
        }
    }

    private func summaryPill(_ label: LocalizedStringKey, ink: Color, fill: Color) -> some View {
        Text(label)
            .font(.caption.weight(.semibold))
            .foregroundStyle(ink)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background(fill, in: Capsule())
    }

    private var chargerMap: some View {
        let coordinates = (detail?.chargers ?? []).compactMap(\.mapCoordinate)
        let center = CLLocationCoordinate2D(latitude: station.latitude, longitude: station.longitude)
        let region = MKCoordinateRegion(
            center: center,
            span: MKCoordinateSpan(latitudeDelta: 0.008, longitudeDelta: 0.008)
        )
        return Map(initialPosition: .region(region), interactionModes: [.zoom, .pan], selection: $pinSelection) {
            if coordinates.isEmpty {
                Marker(station.name, systemImage: "bolt.fill", coordinate: center)
                    .tint(MapPalette.green)
            } else if let detail {
                ForEach(Array(detail.chargers.enumerated()), id: \.element.id) { index, charger in
                    if let coordinate = charger.mapCoordinate {
                        Marker("\(index + 1) · \(charger.label), \(Text(charger.status.title))",
                               monogram: Text("\(index + 1)"), coordinate: coordinate)
                            .tint(charger.status == .available ? MapPalette.green : MapPalette.muted)
                            .tag(charger.id)
                    }
                }
            }
        }
        .mapStyle(.standard(elevation: .flat, emphasis: .muted, pointsOfInterest: .excludingAll))
        .frame(height: 240)
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .overlay(alignment: .bottomTrailing) {
            Button {
                let item = MKMapItem(placemark: MKPlacemark(coordinate: center))
                item.name = detail?.name ?? station.name
                item.openInMaps()
            } label: {
                Label("Open in Maps", systemImage: "map")
                    .font(.caption.weight(.semibold))
                    .padding(.horizontal, 10)
                    .padding(.vertical, 7)
                    .background(.regularMaterial, in: Capsule())
            }
            .buttonStyle(.plain)
            .padding(10)
        }
        .accessibilityLabel("Charger map")
    }

    private func chargerList(_ detail: StationDetail) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if detail.chargers.isEmpty {
                Text("No chargers listed.")
                    .foregroundStyle(MapPalette.muted)
                    .padding(.vertical, 8)
            }
            ForEach(Array(detail.chargers.enumerated()), id: \.element.id) { index, charger in
                chargerRow(charger, number: index + 1, statusAsOf: detail.statusAsOf)
                    .id(charger.id)
            }
        }
    }

    private func chargerRow(_ charger: Charger, number: Int, statusAsOf: Date) -> some View {
        let accentColor: Color = switch charger.status {
        case .available: MapPalette.green
        case .occupied: MapPalette.occupiedText
        case .outOfService: MapPalette.failureText
        case .unreported: MapPalette.muted
        }
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 8) {
                if let count = charger.photoCount, count > 0 {
                    PhotoRing(thumbnail: charger.latestPhotoThumbnailUrl, count: count, label: charger.label) {
                        storySubject = photoSubject(charger)
                    }
                }
                if charger.mapCoordinate != nil {
                    Text("\(number)")
                        .font(.caption2.bold())
                        .padding(5)
                        .background(MapPalette.lime, in: Circle())
                        .accessibilityLabel("Map pin \(number)")
                }
                Text(charger.label)
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                Spacer()
                MapStatusChip(
                    title: charger.availableByTimer ? "Available · estimate ended" : charger.status.title,
                    status: charger.status
                )
            }

            if !charger.connectorTypes.isEmpty {
                HStack(spacing: 6) {
                    ForEach(charger.connectorShortLabels(locale: locale), id: \.self) { label in
                        Text(label)
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(MapPalette.muted)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 4)
                            .background(MapPalette.wash, in: Capsule())
                    }
                    Spacer(minLength: 0)
                }
            }

            if charger.status == .occupied, let deadline = charger.occupiedUntil {
                TimelineView(.periodic(from: .now, by: 5)) { _ in
                    let elapsed = receivedAt.duration(to: .now).components.seconds
                    let seconds = deadline.timeIntervalSince(statusAsOf) - Double(elapsed)
                    Label(seconds > 0 ? remainingText(seconds) : "Checking availability…",
                          systemImage: "clock")
                        .font(.footnote.monospacedDigit())
                        .foregroundStyle(MapPalette.occupiedText)
                }
            }

            HStack(alignment: .center, spacing: 8) {
                if let report = charger.latestReportAt {
                    let mins = max(1, Int(-report.timeIntervalSinceNow / 60))
                    Text(mins >= 60 ? "Reported \(mins / 60) hr ago" : "Reported \(mins) min ago")
                        .font(.caption)
                        .foregroundStyle(MapPalette.muted)
                }
                Spacer(minLength: 0)
                addPhotoButton(photoSubject(charger))
                if let onReport {
                    Button("Report status") { onReport(station.id, charger) }
                        .font(.caption.weight(.semibold))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .background(MapPalette.wash, in: Capsule())
                        .accessibilityLabel("Report status for \(charger.label)")
                }
            }
        }
        .padding(13)
        .padding(.leading, 7)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(MapPalette.surface, in: RoundedRectangle(cornerRadius: 15))
        .overlay(alignment: .leading) {
            UnevenRoundedRectangle(topLeadingRadius: 15, bottomLeadingRadius: 15,
                                   bottomTrailingRadius: 0, topTrailingRadius: 0)
                .fill(accentColor.opacity(0.75))
                .frame(width: 5)
        }
        .overlay {
            if pinSelection == charger.id {
                RoundedRectangle(cornerRadius: 15).strokeBorder(accentColor, lineWidth: 2)
            }
        }
        .shadow(color: MapPalette.ink.opacity(pinSelection == charger.id ? 0 : 0.07), radius: 8, x: 0, y: 2)
    }

    private func remainingText(_ seconds: TimeInterval) -> LocalizedStringKey {
        let minutes = max(1, Int((seconds / 60).rounded(.up)))
        return minutes == 1 ? "About 1 min remaining" : "About \(minutes) min remaining"
    }

    private var favoriteButton: some View {
        let isFav = favorites.isFavorite(station.id)
        return Button {
            if session.isSignedIn {
                Task {
                    do {
                        favoriteError = nil
                        try await favorites.toggle(station.id, session: session)
                    }
                    catch { favoriteError = "Could not update favorite. Try again." }
                }
            } else {
                showAuth = true
            }
        } label: {
            Image(systemName: isFav ? "heart.fill" : "heart")
                .font(.system(size: 18, weight: .medium))
                .foregroundStyle(isFav ? Color.red : MapPalette.muted)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(isFav ? "Remove from favorites" : "Save to favorites")
        .buttonStyle(.plain)
    }

    /// Signed-in viewers get photo counts that exclude authors they blocked.
    private func fetchDetail() async throws -> StationDetail {
        guard session.isSignedIn else { return try await api.station(id: station.id) }
        do {
            return try await session.authorized("GET", "stations/\(station.id.uuidString.lowercased())",
                                                decoder: StationAPI.decoder())
        } catch APIError.status(401, _) {
            return try await api.station(id: station.id)
        } catch APIError.status(404, _) {
            throw StationAPIError.stationUnavailable
        } catch APIError.status(400, _) {
            throw StationAPIError.invalidRequest
        }
    }

    private func loadChargers() async {
        error = nil
        refreshAfter = nil
        do {
            let updated = try await fetchDetail()
            try Task.checkCancellation()
            detail = updated
            receivedAt = .now
            refreshAfter = updated.nextStatusChangeAt.map { max(1, $0.timeIntervalSince(updated.statusAsOf)) }
        } catch {
            guard !Task.isCancelled else { return }
            self.error = StationAPIError.message(for: error)
            if detail != nil { refreshAfter = 20 }
        }
    }
}

private struct DetailsRequest: Equatable {
    let revision: Int
    let refreshRevision: Int
    let signedIn: Bool
}
