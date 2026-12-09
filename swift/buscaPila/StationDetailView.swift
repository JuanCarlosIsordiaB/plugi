import MapKit
import SwiftUI

struct StationDetailView: View {
    let station: StationReference
    let api: StationAPI
    let refreshRevision: Int
    let onBack: () -> Void
    let onReport: ((UUID, Charger) -> Void)?

    @Environment(\.scenePhase) private var scenePhase
    @State private var detail: StationDetail?
    @State private var error: String?
    @State private var revision = 0
    @State private var pinSelection: UUID?
    @State private var receivedAt = ContinuousClock.now
    @State private var refreshAfter: TimeInterval?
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
            }
            .padding(.horizontal, 16)
            .background(MapPalette.surface)
            Divider()

            ScrollViewReader { scroll in
                ScrollView {
                    VStack(alignment: .leading, spacing: 15) {
                        stationHeading
                        chargerMap

                        HStack {
                            Text("Chargers")
                                .font(.title2.bold())
                                .accessibilityAddTraits(.isHeader)
                            Spacer()
                            if let detail {
                                MapStatusChip(title: detail.counts.availabilityLabel, status: detail.counts.markerStatus)
                            }
                        }
                        if let error { mapError(error) { revision += 1 } }
                        if let detail {
                            chargerList(detail)
                        } else if error == nil {
                            ProgressView("Loading station…")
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
        .task(id: DetailsRequest(revision: revision, refreshRevision: refreshRevision)) {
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
        VStack(alignment: .leading, spacing: 6) {
            Text(detail?.name ?? station.name)
                .font(.largeTitle.bold())
                .accessibilityAddTraits(.isHeader)
                .accessibilityFocused($titleFocused)
            Text(detail?.address ?? station.address)
                .foregroundStyle(MapPalette.muted)
        }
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
                        Marker("\(index + 1) · \(charger.label), \(charger.status.title)",
                               monogram: Text("\(index + 1)"), coordinate: coordinate)
                            .tint(charger.status == .available ? MapPalette.green : MapPalette.muted)
                            .tag(charger.id)
                    }
                }
            }
        }
        .mapStyle(.standard(elevation: .flat, emphasis: .muted, pointsOfInterest: .excludingAll))
        .frame(height: 215)
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .accessibilityLabel("Charger map")
    }

    private func chargerList(_ detail: StationDetail) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            if detail.chargers.isEmpty {
                Text("No chargers listed.")
                    .foregroundStyle(MapPalette.muted)
            }
            ForEach(Array(detail.chargers.enumerated()), id: \.element.id) { index, charger in
                chargerRow(charger, number: index + 1, statusAsOf: detail.statusAsOf)
                    .id(charger.id)
            }
            Text("Status checked \(detail.statusAsOf.formatted(date: .abbreviated, time: .shortened))")
                .font(.footnote)
                .foregroundStyle(MapPalette.muted)
        }
    }

    private func chargerRow(_ charger: Charger, number: Int, statusAsOf: Date) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                if charger.mapCoordinate != nil {
                    Text("\(number)")
                        .font(.caption.bold())
                        .padding(6)
                        .background(MapPalette.lime, in: Circle())
                        .accessibilityLabel("Map pin \(number)")
                }
                Text(charger.label)
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                Spacer()
            }

            Text(charger.connectors)
                .font(.subheadline)
                .foregroundStyle(MapPalette.muted)

            MapStatusChip(
                title: charger.availableByTimer ? "Available · estimate ended" : charger.status.title,
                status: charger.status
            )

            if charger.status == .occupied, let deadline = charger.occupiedUntil {
                TimelineView(.periodic(from: .now, by: 5)) { _ in
                    let elapsed = receivedAt.duration(to: .now).components.seconds
                    let seconds = deadline.timeIntervalSince(statusAsOf) - Double(elapsed)
                    Text(seconds > 0 ? remainingText(seconds) : "Checking availability…")
                        .font(.footnote.monospacedDigit())
                        .foregroundStyle(MapPalette.muted)
                }
            }
            if let report = charger.latestReportAt {
                Text("Reported \(report, style: .relative) ago")
                    .font(.footnote)
                    .foregroundStyle(MapPalette.muted)
            }
            if let onReport {
                Button("Report") { onReport(station.id, charger) }
                    .font(.subheadline.bold())
                    .padding(.horizontal, 14)
                    .frame(minHeight: 44)
                    .background(MapPalette.wash, in: RoundedRectangle(cornerRadius: 10))
                    .accessibilityLabel("Report status for \(charger.label)")
            }
        }
        .padding(13)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(MapPalette.surface, in: RoundedRectangle(cornerRadius: 15))
        .overlay(RoundedRectangle(cornerRadius: 15).strokeBorder(
            pinSelection == charger.id ? MapPalette.green : MapPalette.line,
            lineWidth: pinSelection == charger.id ? 2 : 1
        ))
    }

    private func remainingText(_ seconds: TimeInterval) -> String {
        let minutes = max(1, Int((seconds / 60).rounded(.up)))
        return minutes == 1 ? "About 1 min remaining" : "About \(minutes) min remaining"
    }

    private func loadChargers() async {
        error = nil
        refreshAfter = nil
        do {
            let updated = try await api.station(id: station.id)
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
}
