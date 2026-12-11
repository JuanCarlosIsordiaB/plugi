import CoreLocation
import MapKit
import SwiftUI
import UIKit

struct StationMapView: View {
    var onReport: ((UUID, Charger) -> Void)? = nil
    var onProposal: (() -> Void)? = nil
    var refreshRevision = 0
    var headerHeight: CGFloat = 0

    private static let initialRegion = MKCoordinateRegion(
        center: CLLocationCoordinate2D(latitude: 22.15, longitude: -100.97),
        span: MKCoordinateSpan(latitudeDelta: 0.25, longitudeDelta: 0.40)
    )
    private static let initialViewport = StationViewport(south: 22.025, west: -101.17, north: 22.275, east: -100.77)

    @EnvironmentObject private var session: AuthSession
    @EnvironmentObject private var favorites: FavoritesStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.locale) private var locale
    @Environment(\.openURL) private var openURL
    @StateObject private var location = MapLocation()
    @FocusState private var searchFocused: Bool
    @GestureState private var drawerDrag: CGFloat?
    @State private var drawerDetent = MapDrawerDetent.collapsed
    @State private var drawerGripHeight: CGFloat = 64
    @State private var searchOpen = false
    @State private var search = ""
    @State private var availableOnly = false
    @State private var favoritesOnly = false
    @State private var camera = MapCameraPosition.region(Self.initialRegion)
    @State private var region = Self.initialRegion
    @State private var request = MapRequest(viewport: Self.initialViewport)
    @State private var stations: [Station]?
    @State private var error: LocalizedStringKey?
    @State private var receivedAt = ContinuousClock.now
    @State private var refreshDelay: TimeInterval?
    @State private var selectedID: UUID?
    @State private var selectedStation: Station?
    @State private var groupedIDs: Set<UUID>?
    @State private var drawerSelection: Int = 0

    private let api = StationAPI()

    private var filteredStations: [Station] {
        let term = search.trimmingCharacters(in: .whitespacesAndNewlines)
        let matches = (stations ?? []).filter { station in
            (!availableOnly || station.counts.available > 0) &&
            (!favoritesOnly || favorites.isFavorite(station.id)) &&
                (term.isEmpty || "\(station.name) \(station.address)".localizedStandardContains(term))
        }
        guard let origin = location.position else { return matches }
        return matches.map { ($0, origin.distance(from: $0.location)) }
            .sorted { $0.1 < $1.1 }
            .map { $0.0 }
    }

    private var drawerTitle: LocalizedStringKey {
        if error != nil, stations == nil { return "Could not load stations" }
        return groupedIDs == nil ? "Stations in view" : "Selected stations"
    }

    private var drawerAnimation: Animation? {
        reduceMotion ? nil : .smooth(duration: 0.25)
    }

    var body: some View {
        GeometryReader { geometry in
            let drawer = DrawerLayout(height: max(0, geometry.size.height - headerHeight), grip: drawerGripHeight)
            let filtered = filteredStations
            let listed = groupedIDs.map { ids in filtered.filter { ids.contains($0.id) } } ?? filtered
            ZStack {
                VStack(spacing: 0) {
                    map(width: geometry.size.width, stations: filtered)
                        .frame(maxHeight: .infinity)
                    stationDrawer(layout: drawer, stations: listed)
                }
                .animation(drawerDrag == nil ? drawerAnimation : nil, value: drawerDrag)
                .accessibilityHidden(selectedStation != nil)
                .allowsHitTesting(selectedStation == nil)

                if let selectedStation {
                    StationDetailView(
                        station: StationReference(selectedStation),
                        api: api,
                        refreshRevision: refreshRevision,
                        onBack: { self.selectedStation = nil },
                        onReport: onReport
                    )
                    .id(selectedStation.id)
                    .padding(.top, headerHeight)
                    .background(MapPalette.paper)
                }
            }
        }
        .background(MapPalette.paper)
        .foregroundStyle(MapPalette.ink)
        .tint(MapPalette.green)
        .environment(\.colorScheme, .light)
        .ignoresSafeArea(.keyboard, edges: .bottom)
        .task(id: request) {
            await loadStations(request)
        }
        .task(id: refreshDelay) {
            guard let refreshDelay else { return }
            do {
                try await Task.sleep(for: .seconds(refreshDelay))
                request.revision += 1
            } catch {}
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { request.revision += 1 }
        }
        .onChange(of: refreshRevision) { _, _ in request.revision += 1 }
        .onChange(of: location.position) { _, position in
            guard let position else { return }
            search = ""
            selectedID = nil
            selectedStation = nil
            groupedIDs = nil
            searchOpen = false
            searchFocused = false
            move(to: MKCoordinateRegion(
                center: position.coordinate,
                span: MKCoordinateSpan(latitudeDelta: 0.065, longitudeDelta: 0.065)
            ))
        }
        .onChange(of: search) { _, _ in groupedIDs = nil }
        .onChange(of: availableOnly) { _, _ in groupedIDs = nil }
        .onChange(of: favoritesOnly) { _, _ in groupedIDs = nil }
    }

    private func map(width: CGFloat, stations: [Station]) -> some View {
        let pins = stations.flatMap { $0.pins(showChargers: request.includeChargers) }
        let groups = MapPinGroup.group(pins, width: width, region: region, showChargers: request.includeChargers)
        return Map(position: $camera, interactionModes: [.pan, .zoom]) {
            if let position = location.position {
                Annotation("Your location", coordinate: position.coordinate) {
                    Circle().fill(.blue).overlay(Circle().strokeBorder(.white, lineWidth: 2))
                        .frame(width: 15, height: 15)
                        .accessibilityLabel("Your location")
                }
            }
            ForEach(groups) { group in
                let estimate = group.pins.count == 1 || request.includeChargers ? group.estimate : nil
                Annotation(group.title, coordinate: group.coordinate, anchor: .bottom) {
                    Button { select(group) } label: {
                        pinLabel(group, estimate: estimate)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(group.title)
                    .accessibilityValue(estimate.map { estimate -> LocalizedStringKey in
                        "Next occupied estimate ends at \(estimate.deadline.formatted(.dateTime.year().month(.abbreviated).day().hour().minute().locale(locale)))"
                    } ?? "")
                    .accessibilityHint(group.pins.count > 1 && !request.includeChargers
                        ? "Zooms in on these chargers" : "Shows stations in the list")
                }
            }
        }
        .mapStyle(.standard(elevation: .flat, emphasis: .muted, pointsOfInterest: .excludingAll))
        .ignoresSafeArea(.container, edges: .top)
        .onMapCameraChange(frequency: .onEnd) { context in
            guard let viewport = StationViewport(region: context.region) else { return }
            let moved = abs(region.center.latitude - context.region.center.latitude) > 0.00001 ||
                abs(region.center.longitude - context.region.center.longitude) > 0.00001
            region = context.region
            let showChargers = context.region.span.longitudeDelta <= 360 * Double(width) / (256 * 32_768)
            if request.viewport != viewport || request.includeChargers != showChargers {
                if moved || request.includeChargers != showChargers { groupedIDs = nil }
                request.viewport = viewport
                request.includeChargers = showChargers
            }
        }
        .overlay(alignment: .topLeading) {
            if drawerDetent != .expanded {
                searchControls
                    .padding(12)
                    .padding(.top, headerHeight)
            }
        }
    }

    private var searchControls: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button {
                searchOpen.toggle()
                if !searchOpen { searchFocused = false }
            } label: {
                let activeFilters = availableOnly || favoritesOnly || !search.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.subheadline.weight(.bold))
                    Text(activeFilters ? "Search & filters" : "Search stations")
                        .font(.subheadline.weight(.semibold))
                    if activeFilters {
                        Image(systemName: "line.3.horizontal.decrease.circle.fill")
                            .foregroundStyle(MapPalette.green)
                            .accessibilityHidden(true)
                    }
                }
                .foregroundStyle(MapPalette.ink)
                .padding(.horizontal, 18)
                .frame(height: 50)
                .background(MapPalette.paper, in: Capsule())
                .shadow(color: .black.opacity(0.14), radius: 12, x: 0, y: 3)
            }
            .buttonStyle(.plain)
            .accessibilityValue(searchOpen ? "Expanded" : "Collapsed")

            if searchOpen {
                VStack(alignment: .leading, spacing: 8) {
                    TextField("Station name or address", text: $search)
                        .textInputAutocapitalization(.never)
                        .submitLabel(.search)
                        .focused($searchFocused)
                        .onSubmit {
                            searchFocused = false
                            searchOpen = false
                            setDrawer(.mid)
                        }
                        .padding(.horizontal, 10)
                        .frame(minHeight: 44)
                        .background(MapPalette.paper, in: RoundedRectangle(cornerRadius: 10))
                        .accessibilityHint("Searches the visible area")
                    Button {
                        availableOnly.toggle()
                        if drawerDetent == .collapsed { setDrawer(.mid) }
                    } label: {
                        Label("Available chargers", systemImage: availableOnly ? "checkmark.circle.fill" : "circle")
                            .frame(minHeight: 44)
                    }
                    .accessibilityAddTraits(availableOnly ? .isSelected : [])
                    Button {
                        favoritesOnly.toggle()
                        if drawerDetent == .collapsed { setDrawer(.mid) }
                    } label: {
                        Label("Saved stations", systemImage: favoritesOnly ? "heart.fill" : "heart")
                            .frame(minHeight: 44)
                            .foregroundStyle(favoritesOnly ? Color.red : MapPalette.ink)
                    }
                    .accessibilityAddTraits(favoritesOnly ? .isSelected : [])
                    Button {
                        searchFocused = false
                        location.locate()
                    } label: {
                        Label(location.locating ? "Locating…" : "Use my location", systemImage: "location")
                            .frame(minHeight: 44)
                    }
                    .disabled(location.locating)

                    if let message = location.message {
                        Text(message)
                            .font(.footnote)
                            .foregroundStyle(MapPalette.muted)
                    }
                    if location.settingsAvailable {
                        Button("Open Settings") {
                            if let url = URL(string: UIApplication.openSettingsURLString) { openURL(url) }
                        }
                        .frame(minHeight: 44)
                    }
                }
                .font(.subheadline.weight(.semibold))
                .padding(12)
                .background(MapPalette.paper, in: RoundedRectangle(cornerRadius: 16))
                .shadow(color: .black.opacity(0.12), radius: 10, x: 0, y: 3)
                .frame(maxWidth: 330, alignment: .leading)
            }
        }
        .fixedSize(horizontal: !searchOpen, vertical: true)
    }

    private func stationDrawer(layout: DrawerLayout, stations listedStations: [Station]) -> some View {
        let height = layout.height(at: drawerDetent, drag: drawerDrag ?? 0)
        let showsResults = drawerDetent != .collapsed || height > layout.grip
        let shape = UnevenRoundedRectangle(topLeadingRadius: 20, topTrailingRadius: 20)
        return VStack(spacing: 0) {
            drawerHeader(layout: layout, stationCount: stations == nil ? nil : listedStations.count)
            stationResults(listedStations)
                .allowsHitTesting(showsResults && drawerDrag == nil)
                .accessibilityHidden(!showsResults)
        }
        .frame(height: height, alignment: .top)
        .background(MapPalette.paper)
        .clipShape(shape)
        .shadow(color: MapPalette.ink.opacity(0.1), radius: 20, x: 0, y: -6)
    }

    private func drawerHeader(layout: DrawerLayout, stationCount: Int?) -> some View {
        VStack(spacing: 2) {
            Capsule()
                .fill(drawerDrag == nil ? MapPalette.green.opacity(0.45) : MapPalette.green)
                .frame(width: 42, height: 4)
                .accessibilityHidden(true)
            if dynamicTypeSize.isAccessibilitySize {
                VStack(alignment: .leading, spacing: 4) {
                    drawerHeading(stationCount: stationCount)
                    HStack(spacing: 4) {
                        Spacer(minLength: 0)
                        drawerActions
                    }
                }
            } else {
                HStack(spacing: 4) {
                    drawerHeading(stationCount: stationCount)
                    Spacer(minLength: 0)
                    drawerActions
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 7)
        .frame(maxWidth: .infinity, minHeight: 64)
        .fixedSize(horizontal: false, vertical: true)
        .onGeometryChange(for: CGFloat.self) { geometry in
            geometry.size.height
        } action: { height in
            drawerGripHeight = height
        }
        .contentShape(Rectangle())
        .gesture(
            DragGesture(minimumDistance: 8, coordinateSpace: .global)
                .updating($drawerDrag) { value, drag, transaction in
                    transaction.animation = nil
                    drag = value.translation.height
                }
                .onEnded { value in
                    let height = layout.height(at: drawerDetent, drag: value.translation.height)
                    let momentum = value.predictedEndTranslation.height - value.translation.height
                    let projectedHeight = height - max(-110, min(110, momentum))
                    setDrawer(layout.nearest(to: projectedHeight))
                }
        )
    }

    private func drawerHeading(stationCount: Int?) -> some View {
        HStack(spacing: 7) {
            Text(drawerTitle)
                .font(.headline)
                .lineLimit(dynamicTypeSize.isAccessibilitySize ? 2 : 1)
                .minimumScaleFactor(0.75)
            if let stationCount {
                Text(stationCount.formatted(.number.locale(locale)))
                    .font(.caption.weight(.bold).monospacedDigit())
                    .fixedSize()
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(MapPalette.lime, in: Capsule())
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityAddTraits(.isHeader)
        .accessibilityLabel(drawerTitle)
        .accessibilityValue(stationCount.map { count -> LocalizedStringKey in
            count == 1 ? "1 station, \(Text(drawerDetent.title))" : "\(count) stations, \(Text(drawerDetent.title))"
        } ?? drawerDetent.title)
    }

    @ViewBuilder
    private var drawerActions: some View {
        if drawerDetent == .collapsed {
            Button {
                setDrawer(.mid)
            } label: {
                Label("Show list", systemImage: "chevron.up")
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
                    .padding(.horizontal, 12)
                    .frame(minHeight: 34)
                    .background(MapPalette.lime, in: Capsule())
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Show station list")
        } else {
            drawerButton("Refresh stations", icon: "arrow.clockwise") { request.revision += 1 }
            drawerButton(drawerDetent == .mid ? "Hide station list" : "Reduce station list height",
                         icon: "chevron.down") { setDrawer(drawerDetent.stepped(-1)) }
            if drawerDetent == .mid {
                drawerButton("Expand station list", icon: "chevron.up") { setDrawer(.expanded) }
            }
        }
    }

    private func drawerButton(_ title: LocalizedStringKey, icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(MapPalette.green)
                .frame(width: 34, height: 34)
                .background(MapPalette.wash, in: Circle())
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
    }

    private func stationResults(_ listedStations: [Station]) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    if groupedIDs != nil {
                        Button("Show all stations") { groupedIDs = nil }
                            .frame(minHeight: 44)
                    }
                    if location.position != nil {
                        Text("Nearest to your location first")
                            .font(.footnote)
                            .foregroundStyle(MapPalette.muted)
                    }
                    if let error {
                        mapError(error)
                    } else if stations == nil {
                        ProgressView("Loading stations…")
                    } else if listedStations.isEmpty {
                        emptyResults
                    }
                    LazyVStack(spacing: 0) {
                        ForEach(listedStations) { station in
                            Button {
                                selectedID = station.id
                                selectedStation = station
                                searchFocused = false
                                searchOpen = false
                            } label: {
                                StationResultRow(station: station, selected: selectedID == station.id,
                                                 distance: location.position?.distance(from: station.location),
                                                 isFavorite: favorites.isFavorite(station.id))
                            }
                            .buttonStyle(.plain)
                            .id(station.id)
                            .accessibilityAddTraits(selectedID == station.id ? .isSelected : [])
                            if station.id != listedStations.last?.id {
                                Rectangle()
                                    .fill(MapPalette.line)
                                    .frame(height: 0.5)
                                    .padding(.leading, 4)
                            }
                        }
                    }
                    if stations?.count == StationViewport.limit {
                        Text("Showing up to 200 stations. Zoom in to narrow the area.")
                            .font(.footnote)
                            .foregroundStyle(MapPalette.muted)
                    }
                    if let onProposal {
                        Button("Propose a station", systemImage: "plus.circle", action: onProposal)
                            .frame(minHeight: 44)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 18)
            }
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: drawerSelection) { _, _ in
                if let selectedID { proxy.scrollTo(selectedID, anchor: .top) }
                else if let first = listedStations.first { proxy.scrollTo(first.id, anchor: .top) }
            }
            .onChange(of: drawerDetent) { previous, current in
                if previous == .collapsed, current != .collapsed, let selectedID {
                    proxy.scrollTo(selectedID, anchor: .top)
                }
            }
            .onAppear {
                if let selectedID { proxy.scrollTo(selectedID, anchor: .top) }
            }
        }
    }

    private var emptyResults: some View {
        VStack(alignment: .leading, spacing: 7) {
            let hasFilters = availableOnly || favoritesOnly || !search.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            Label(hasFilters ? "No matching stations" : "No stations in this area", systemImage: "map")
                .font(.headline)
            Text(hasFilters
                ? (favoritesOnly && !availableOnly && search.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    ? "You haven't saved any stations yet."
                    : "Try a different station name or address, or clear the filters.")
                : "Zoom out or move the map to explore another area.")
                .font(.subheadline)
                .foregroundStyle(MapPalette.muted)
            if hasFilters {
                Button("Clear filters") {
                    search = ""
                    availableOnly = false
                    favoritesOnly = false
                }
                .frame(minHeight: 44)
            }
        }
    }

    private func pinLabel(_ group: MapPinGroup, estimate: MapEstimate?) -> some View {
        let selected = group.pins.contains { $0.stationID == selectedID }
        let counts = group.counts
        let status = counts.markerStatus
        let colors: (ink: Color, fill: Color) = switch status {
        case .available: (MapPalette.green, MapPalette.available)
        case .occupied: (MapPalette.occupiedText, MapPalette.occupied)
        case .outOfService: (MapPalette.failureText, MapPalette.failure)
        case .unreported where counts.occupied > 0 || counts.outOfService > 0:
            (MapPalette.occupiedText, MapPalette.occupied)
        case .unreported: (MapPalette.muted, MapPalette.wash)
        }
        let shape = RoundedRectangle(cornerRadius: 11)

        return HStack(spacing: 6) {
            Image(systemName: status.symbol)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.white)
                .frame(minWidth: 23, minHeight: 23)
                .background(colors.ink, in: RoundedRectangle(cornerRadius: 6))
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 2) {
                Text(group.caption)
                    .font(.subheadline.weight(.semibold))
                    .monospacedDigit()
                    .lineLimit(1)
                if request.includeChargers && group.pins.count > 1 {
                    Text(counts.availabilityLabel)
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(selected ? MapPalette.lime : colors.ink)
                        .lineLimit(1)
                        .accessibilityHidden(true)
                }
                if let estimate {
                    TimelineView(.periodic(from: .now, by: 1)) { _ in
                        let seconds = estimate.secondsRemaining(since: receivedAt)
                        if seconds > 0 {
                            let time = String(format: "%02d:%02d", seconds / 60, seconds % 60)
                            Text(request.includeChargers ? "Next in \(time)" : status == .available ? "1 more in \(time)" : "1 available in \(time)")
                                .font(.caption2.weight(.semibold))
                                .monospacedDigit()
                                .foregroundStyle(selected ? MapPalette.lime : MapPalette.occupiedText)
                                .accessibilityHidden(true)
                        }
                    }
                }
            }
        }
        .padding(.leading, 5)
        .padding(.trailing, 8)
        .padding(.vertical, 5)
        .foregroundStyle(selected ? .white : MapPalette.ink)
        .background(selected ? MapPalette.ink : colors.fill, in: shape)
        .overlay(shape.strokeBorder(selected ? MapPalette.lime : colors.ink.opacity(0.55), lineWidth: selected ? 2 : 1))
        .shadow(color: MapPalette.ink.opacity(0.12), radius: 2, y: 1)
        .frame(minWidth: 44, minHeight: 44)
        .contentShape(Rectangle())
    }

    private func select(_ group: MapPinGroup) {
        if group.pins.count > 1 && !request.includeChargers {
            zoom(by: 0.3, center: group.coordinate)
            return
        }
        searchFocused = false
        searchOpen = false
        let stationIDs = Set(group.pins.map(\.stationID))
        groupedIDs = stationIDs.count > 1 ? stationIDs : nil
        selectedID = stationIDs.count == 1 ? stationIDs.first : nil
        if drawerDetent == .collapsed { setDrawer(.mid) }
        drawerSelection += 1
    }

    private func setDrawer(_ detent: MapDrawerDetent) {
        if detent == .expanded {
            searchFocused = false
            searchOpen = false
        }
        withAnimation(drawerAnimation) { drawerDetent = detent }
    }

    private func zoom(by factor: Double, center: CLLocationCoordinate2D) {
        let span = MKCoordinateSpan(
            latitudeDelta: min(170, max(0.0015, region.span.latitudeDelta * factor)),
            longitudeDelta: min(359, max(0.0015, region.span.longitudeDelta * factor))
        )
        move(to: MKCoordinateRegion(center: center, span: span))
    }

    private func move(to region: MKCoordinateRegion) {
        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.3)) {
            camera = .region(region)
        }
    }

    private func loadStations(_ query: MapRequest) async {
        error = nil
        refreshDelay = nil
        do {
            try await Task.sleep(for: .milliseconds(250))
            let updated = try await api.stations(in: query.viewport, includeChargers: query.includeChargers)
            try Task.checkCancellation()
            receivedAt = .now
            stations = updated
            refreshDelay = updated.compactMap { station in
                station.nextStatusChangeAt.map { max(1, $0.timeIntervalSince(station.statusAsOf)) }
            }.min()
        } catch {
            guard !Task.isCancelled else { return }
            self.error = StationAPIError.message(for: error)
            if stations != nil { refreshDelay = 20 }
        }
    }
}

private struct MapRequest: Equatable {
    var viewport: StationViewport
    var includeChargers = false
    var revision = 0
}

private enum MapDrawerDetent: Int, CaseIterable {
    case collapsed, mid, expanded

    var title: LocalizedStringKey {
        switch self {
        case .collapsed: "Collapsed"
        case .mid: "Half open"
        case .expanded: "Expanded"
        }
    }

    func stepped(_ amount: Int) -> Self {
        Self(rawValue: rawValue + amount) ?? self
    }
}

private struct DrawerLayout {
    let height: CGFloat
    let grip: CGFloat

    private var expanded: CGFloat { max(grip, height - 62) }

    func height(at detent: MapDrawerDetent, drag: CGFloat = 0) -> CGFloat {
        let positions = [grip, grip + (expanded - grip) / 2, expanded]
        return min(expanded, max(grip, positions[detent.rawValue] - drag))
    }

    func nearest(to point: CGFloat) -> MapDrawerDetent {
        MapDrawerDetent.allCases.min { abs(height(at: $0) - point) < abs(height(at: $1) - point) } ?? .collapsed
    }
}

private struct StationResultRow: View {
    let station: Station
    let selected: Bool
    let distance: CLLocationDistance?
    let isFavorite: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(station.name)
                    .font(.headline)
                    .lineLimit(1)
                Text(station.address)
                    .font(.caption)
                    .foregroundStyle(MapPalette.muted)
                    .lineLimit(1)
                let count = station.counts.total
                Text(count == 1 ? "1 charger" : "\(count) chargers")
                    .font(.caption)
                    .foregroundStyle(MapPalette.muted)
            }
            .frame(maxWidth: .infinity, alignment: .leading)

            VStack(alignment: .trailing, spacing: 5) {
                availability
                if let distance { distanceText(distance) }
                if isFavorite {
                    Image(systemName: "heart.fill")
                        .font(.system(size: 10))
                        .foregroundStyle(Color.red.opacity(0.75))
                }
            }
            .padding(.top, 1)
        }
        .padding(.vertical, 14)
        .padding(.horizontal, 4)
        .background(selected ? MapPalette.wash : .clear, in: RoundedRectangle(cornerRadius: 10))
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private var availability: some View {
        let status = station.counts.markerStatus
        let colors: (text: Color, fill: Color) = switch status {
        case .available: (MapPalette.green, MapPalette.available)
        case .occupied: (MapPalette.occupiedText, MapPalette.occupied)
        case .outOfService: (MapPalette.failureText, MapPalette.failure)
        case .unreported where station.counts.occupied > 0 || station.counts.outOfService > 0:
            (MapPalette.occupiedText, MapPalette.occupied)
        case .unreported: (MapPalette.muted, MapPalette.wash)
        }
        return Text(station.counts.availabilityLabel)
            .font(.caption.weight(.semibold))
            .foregroundStyle(colors.text)
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(colors.fill, in: Capsule())
    }

    @Environment(\.locale) private var locale

    private func distanceText(_ distance: CLLocationDistance) -> some View {
        Text(Measurement(value: distance / 1_000, unit: UnitLength.kilometers)
            .formatted(.measurement(width: .abbreviated,
                                    numberFormatStyle: .number.precision(.fractionLength(0...1))).locale(locale)))
            .font(.caption)
            .foregroundStyle(MapPalette.muted)
    }
}

struct MapStatusChip: View {
    let title: LocalizedStringKey
    let status: ChargerStatus

    var body: some View {
        Label(title, systemImage: status.symbol)
            .font(.caption.weight(.semibold))
            .foregroundStyle(status == .occupied ? MapPalette.occupiedText : MapPalette.green)
            .padding(.horizontal, 9)
            .padding(.vertical, 5)
            .background(status.chipColor, in: Capsule())
    }
}

enum MapPalette {
    static let ink = Color(red: 30 / 255, green: 40 / 255, blue: 34 / 255)
    static let green = Color(red: 37 / 255, green: 76 / 255, blue: 54 / 255)
    static let muted = Color(red: 88 / 255, green: 96 / 255, blue: 88 / 255)
    static let line = Color(red: 217 / 255, green: 220 / 255, blue: 209 / 255)
    static let wash = Color(red: 238 / 255, green: 240 / 255, blue: 230 / 255)
    static let available = Color(red: 234 / 255, green: 242 / 255, blue: 213 / 255)
    static let paper = Color(red: 248 / 255, green: 247 / 255, blue: 242 / 255)
    static let surface = Color(red: 1, green: 254 / 255, blue: 250 / 255)
    static let lime = Color(red: 208 / 255, green: 244 / 255, blue: 118 / 255)
    static let occupied = Color(red: 252 / 255, green: 240 / 255, blue: 215 / 255)
    static let occupiedText = Color(red: 114 / 255, green: 74 / 255, blue: 0)
    static let failure = Color(red: 1, green: 240 / 255, blue: 236 / 255)
    static let failureText = Color(red: 116 / 255, green: 52 / 255, blue: 33 / 255)
}

func mapError(_ message: LocalizedStringKey, retry: (() -> Void)? = nil) -> some View {
    VStack(alignment: .leading, spacing: 4) {
        Text(message)
        if let retry {
            Button("Retry", action: retry)
                .frame(minHeight: 44)
        }
    }
    .font(.subheadline)
    .foregroundStyle(MapPalette.failureText)
    .padding(.horizontal, 12)
    .padding(.top, 10)
    .padding(.bottom, retry == nil ? 10 : 0)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(MapPalette.failure, in: RoundedRectangle(cornerRadius: 12))
}

private struct MapPin: Identifiable {
    let id: UUID
    let stationID: UUID
    let label: LocalizedStringKey
    let caption: LocalizedStringKey
    let coordinate: CLLocationCoordinate2D
    let counts: ChargerCounts
    let estimate: MapEstimate?
}

private struct MapPinGroup: Identifiable {
    var pins: [MapPin]
    var id: UUID { pins[0].id }
    var coordinate: CLLocationCoordinate2D { pins[0].coordinate }
    var title: LocalizedStringKey { pins.count == 1 ? pins[0].label : "\(Text(caption)), \(Text(availabilityLabel))" }
    var caption: LocalizedStringKey { pins.count == 1 ? pins[0].caption : (count == 1 ? "1 charger" : "\(count) chargers") }
    var availabilityLabel: LocalizedStringKey { counts.availabilityLabel }
    var estimate: MapEstimate? { pins.compactMap(\.estimate).min { $0.remainingAtReceipt < $1.remainingAtReceipt } }

    private var count: Int { counts.total }
    var counts: ChargerCounts { ChargerCounts(combining: pins.map(\.counts)) }

    static func group(_ pins: [MapPin], width: CGFloat, region: MKCoordinateRegion, showChargers: Bool) -> [Self] {
        guard width > 0, region.span.longitudeDelta > 0 else { return [] }
        let scale = Double(width) / region.span.longitudeDelta
        let latitudeFactor = max(0.15, cos(region.center.latitude * .pi / 180))
        let horizontal = showChargers ? 106.0 : 74.0
        let vertical = 54.0
        var groups: [Self] = []
        for pin in pins {
            if let index = groups.firstIndex(where: { group in
                let dx = abs(StationViewport.wrapLongitude(group.coordinate.longitude - pin.coordinate.longitude))
                let dy = abs(group.coordinate.latitude - pin.coordinate.latitude) / latitudeFactor
                return dx * scale < horizontal && dy * scale < vertical
            }) {
                groups[index].pins.append(pin)
            } else {
                groups.append(Self(pins: [pin]))
            }
        }
        return groups
    }
}

private extension Station {
    var location: CLLocation { CLLocation(latitude: latitude, longitude: longitude) }

    func pins(showChargers: Bool) -> [MapPin] {
        let fallback = MapPin(id: id, stationID: id, label: "\(name), \(Text(counts.availabilityLabel))",
                              caption: counts.availabilityLabel, coordinate: location.coordinate,
                              counts: counts, estimate: MapEstimate(nextStatusChangeAt, asOf: statusAsOf))
        guard showChargers, let chargers else { return [fallback] }
        var mapped: [MapPin] = []
        var unmapped: [Charger] = []
        for (index, charger) in chargers.enumerated() {
            guard let coordinate = charger.mapCoordinate else {
                unmapped.append(charger)
                continue
            }
            mapped.append(MapPin(id: charger.id, stationID: id, label: "\(name), \(charger.label), \(Text(charger.status.title))",
                                 caption: "\(index + 1) · \(Text(charger.status.title))", coordinate: coordinate,
                                 counts: ChargerCounts(chargers: [charger]),
                                 estimate: MapEstimate(charger.occupiedUntil, asOf: statusAsOf)))
        }
        if mapped.isEmpty { return [fallback] }
        if !unmapped.isEmpty {
            let count = unmapped.count
            let remaining = ChargerCounts(chargers: unmapped)
            let deadline = unmapped.compactMap(\.occupiedUntil).min()
            let caption: LocalizedStringKey = count == 1 ? "1 charger · \(Text(remaining.availabilityLabel))" : "\(count) chargers · \(Text(remaining.availabilityLabel))"
            mapped.append(MapPin(id: id, stationID: id, label: "\(name), \(Text(caption))",
                                 caption: caption, coordinate: location.coordinate, counts: remaining,
                                 estimate: MapEstimate(deadline, asOf: statusAsOf)))
        }
        return mapped
    }
}

private struct MapEstimate {
    let deadline: Date
    let remainingAtReceipt: TimeInterval

    init?(_ deadline: Date?, asOf serverTime: Date) {
        guard let deadline else { return nil }
        self.deadline = deadline
        remainingAtReceipt = deadline.timeIntervalSince(serverTime)
    }

    func secondsRemaining(since receivedAt: ContinuousClock.Instant) -> Int {
        let elapsed = receivedAt.duration(to: .now).components
        let seconds = Double(elapsed.seconds) + Double(elapsed.attoseconds) / 1e18
        return Int(max(0, (remainingAtReceipt - seconds).rounded(.up)))
    }

    func cardLabel(secondsRemaining: Int) -> LocalizedStringKey {
        if secondsRemaining == 0 { return "Estimate ended" }
        if secondsRemaining < 60 { return "Next estimate: \(secondsRemaining) sec remaining" }
        return "Next estimate: About \((secondsRemaining + 59) / 60) min remaining"
    }
}

extension Charger {
    var mapCoordinate: CLLocationCoordinate2D? {
        guard let latitude, let longitude else { return nil }
        let coordinate = CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
        return CLLocationCoordinate2DIsValid(coordinate) ? coordinate : nil
    }
}

extension ChargerCounts {
    fileprivate init(combining counts: [Self]) {
        self.init(available: counts.reduce(0) { $0 + $1.available },
                  occupied: counts.reduce(0) { $0 + $1.occupied },
                  outOfService: counts.reduce(0) { $0 + $1.outOfService },
                  unreported: counts.reduce(0) { $0 + $1.unreported })
    }

    fileprivate init(chargers: [Charger]) {
        let grouped = Dictionary(grouping: chargers, by: \.status)
        self.init(available: grouped[.available]?.count ?? 0,
                  occupied: grouped[.occupied]?.count ?? 0,
                  outOfService: grouped[.outOfService]?.count ?? 0,
                  unreported: grouped[.unreported]?.count ?? 0)
    }

    var total: Int { available + occupied + outOfService + unreported }

    var markerStatus: ChargerStatus {
        if available > 0 { return .available }
        if occupied > 0 && outOfService == 0 && unreported == 0 { return .occupied }
        if outOfService > 0 && occupied == 0 && unreported == 0 { return .outOfService }
        return .unreported
    }

    var availabilityLabel: LocalizedStringKey {
        switch markerStatus {
        case .available: return available == 1 ? "1 available" : "\(available) available"
        case .occupied: return "Occupied"
        case .outOfService: return "Out of service"
        case .unreported:
            if occupied > 0 || outOfService > 0 { return "0 available" }
            return unreported > 0 ? "No reports" : "No chargers"
        }
    }
}

private extension ChargerStatus {
    var chipColor: Color {
        switch self {
        case .available: MapPalette.available
        case .occupied: MapPalette.occupied
        case .outOfService, .unreported: MapPalette.wash
        }
    }
}

private extension StationViewport {
    init?(region: MKCoordinateRegion) {
        let center = region.center
        let halfLatitude = region.span.latitudeDelta / 2
        let halfLongitude = region.span.longitudeDelta / 2
        guard CLLocationCoordinate2DIsValid(center), halfLatitude.isFinite,
              halfLongitude.isFinite, halfLatitude > 0, halfLongitude > 0 else { return nil }
        let wrapsWorld = halfLongitude >= 180
        self.init(
            south: max(-90, center.latitude - halfLatitude),
            west: wrapsWorld ? -180 : Self.wrapLongitude(center.longitude - halfLongitude),
            north: min(90, center.latitude + halfLatitude),
            east: wrapsWorld ? 180 : Self.wrapLongitude(center.longitude + halfLongitude)
        )
    }

    static func wrapLongitude(_ longitude: Double) -> Double {
        if longitude < -180 { return longitude + 360 }
        if longitude > 180 { return longitude - 360 }
        return longitude
    }
}

@MainActor
private final class MapLocation: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published private(set) var position: CLLocation?
    @Published private(set) var locating = false
    @Published private(set) var message: LocalizedStringKey?
    @Published private(set) var settingsAvailable = false

    private lazy var manager: CLLocationManager = {
        // Core Location delivers delegate callbacks on the run loop where the manager is created.
        let manager = CLLocationManager()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        return manager
    }()
    private var requestedFix = false
    private var timeout: Task<Void, Never>?

    func locate() {
        guard !locating else { return }
        locating = true
        message = nil
        settingsAvailable = false
        if manager.authorizationStatus == .notDetermined {
            manager.requestWhenInUseAuthorization()
        } else {
            authorizationChanged(manager)
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        MainActor.assumeIsolated { authorizationChanged(manager) }
    }

    private func authorizationChanged(_ manager: CLLocationManager) {
        if manager.authorizationStatus == .denied || manager.authorizationStatus == .restricted {
            position = nil
        }
        guard locating else { return }
        switch manager.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse:
            guard !requestedFix else { return }
            requestedFix = true
            manager.requestLocation()
            timeout = Task { [weak self] in
                do {
                    try await Task.sleep(for: .seconds(12))
                    guard let self, requestedFix else { return }
                    manager.stopUpdatingLocation()
                    finish("Location timed out. Try again or move the map.")
                } catch {}
            }
        case .notDetermined: break
        case .denied:
            settingsAvailable = true
            finish("Location access is off. Allow it in Settings or move the map.")
        case .restricted:
            finish("Location is restricted on this iPhone. Move the map to choose an area.")
        @unknown default: finish("Location is unavailable. Move the map to choose an area.")
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        MainActor.assumeIsolated { receive(locations.last) }
    }

    private func receive(_ location: CLLocation?) {
        guard requestedFix else { return }
        guard let location, location.horizontalAccuracy >= 0 else {
            finish("Your location is unavailable. Try again or move the map.")
            return
        }
        position = location
        finish()
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        MainActor.assumeIsolated {
            guard requestedFix else { return }
            finish("Your location is unavailable. Try again or move the map.")
        }
    }

    private func finish(_ message: LocalizedStringKey? = nil) {
        timeout?.cancel()
        timeout = nil
        locating = false
        requestedFix = false
        self.message = message
    }
}
