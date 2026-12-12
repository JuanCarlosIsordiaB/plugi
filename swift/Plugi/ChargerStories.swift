import SwiftUI

/// Latest charger photo inside a lime-to-green story ring, with the published photo count.
struct ChargerPhotoRing: View {
    let thumbnail: URL?
    let count: Int
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            ZStack(alignment: .bottomTrailing) {
                AsyncImage(url: thumbnail) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    } else {
                        Image(systemName: "photo")
                            .font(.system(size: 16, weight: .medium))
                            .foregroundStyle(MapPalette.green)
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                            .background(MapPalette.wash)
                    }
                }
                .frame(width: 46, height: 46)
                .clipShape(Circle())
                .padding(3)
                .background(MapPalette.surface, in: Circle())
                .padding(2.5)
                .background(
                    LinearGradient(colors: [MapPalette.lime, MapPalette.green],
                                   startPoint: .topLeading, endPoint: .bottomTrailing),
                    in: Circle()
                )

                Text(verbatim: count > 99 ? "99+" : "\(count)")
                    .font(.caption2.bold().monospacedDigit())
                    .foregroundStyle(MapPalette.surface)
                    .padding(.horizontal, 5)
                    .frame(minWidth: 20, minHeight: 20)
                    .background(MapPalette.green, in: Capsule())
                    .overlay(Capsule().strokeBorder(MapPalette.surface, lineWidth: 1.5))
                    .offset(x: 4, y: 2)
            }
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(count == 1 ? "View 1 charger photo" : "View \(count) charger photos")
    }
}

/// Full-screen, story-style viewer for one charger's photos, newest first.
struct ChargerStoryViewer: View {
    @ObservedObject var session: AuthSession
    let stationID: UUID
    let charger: Charger
    let onClose: (_ changed: Bool) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.locale) private var locale
    @State private var photos: [ChargerPhoto] = []
    @State private var loaded = false
    @State private var hasMore = false
    @State private var loadingMore = false
    @State private var failure: RequestMessage?
    @State private var index = 0
    @State private var progress = 0.0
    @State private var held = false
    @State private var readyID: UUID?
    @State private var dragOffset: CGFloat = 0
    @State private var changed = false
    @State private var notice: RequestMessage?
    @State private var noticeID = UUID()
    @State private var busy = false
    @State private var reporting: ChargerPhoto?
    @State private var blocking: ChargerPhoto?
    @State private var deleting: ChargerPhoto?
    @State private var showAuth = false

    private static let duration = 5.0
    private static let tick = 0.05

    private var current: ChargerPhoto? { photos.indices.contains(index) ? photos[index] : nil }
    private var paused: Bool {
        held || busy || reporting != nil || blocking != nil || deleting != nil || showAuth || readyID != current?.id
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            content
                .offset(y: dragOffset)
                .scaleEffect(1 - min(dragOffset, 300) / 1500)
        }
        .preferredColorScheme(.dark)
        .statusBarHidden()
        .simultaneousGesture(dismissDrag)
        .task { await load(reset: true) }
        .task(id: TimerKey(index: index, paused: paused)) { await advanceTimer() }
        .confirmationDialog("Report this photo", isPresented: Binding(
            get: { reporting != nil }, set: { if !$0 { reporting = nil } }
        ), titleVisibility: .visible, presenting: reporting) { photo in
            ForEach(PhotoReportReason.allCases) { reason in
                Button(reason.title) { Task { await report(photo, reason: reason) } }
            }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("Select a reason. Our team reviews every report.")
        }
        .alert("Block this photo's author?", isPresented: Binding(
            get: { blocking != nil }, set: { if !$0 { blocking = nil } }
        ), presenting: blocking) { photo in
            Button("Block author", role: .destructive) { Task { await block(photo) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("You will no longer see photos from this author. You can unblock them in Account → Profile and security → Blocked users.")
        }
        .alert("Delete this photo?", isPresented: Binding(
            get: { deleting != nil }, set: { if !$0 { deleting = nil } }
        ), presenting: deleting) { photo in
            Button("Delete photo", role: .destructive) { Task { await delete(photo) } }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("This permanently removes your photo from this charger.")
        }
        .sheet(isPresented: $showAuth) {
            NavigationStack {
                AccountAccess(session: session) { EmptyView() }
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button("Close") { showAuth = false } }
                    }
            }
            .tint(MapPalette.green)
            .onChange(of: session.isSignedIn) { _, signedIn in
                if signedIn {
                    showAuth = false
                    Task { await load(reset: true) }
                }
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        if let current {
            ZStack(alignment: .top) {
                photoView(current)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .overlay { tapZones }

                VStack(spacing: 10) {
                    progressBars
                    header(current)
                }
                .padding(.horizontal, 12)
                .padding(.top, 8)
                .background(alignment: .top) {
                    LinearGradient(colors: [.black.opacity(0.55), .clear], startPoint: .top, endPoint: .bottom)
                        .frame(height: 140)
                        .ignoresSafeArea()
                        .allowsHitTesting(false)
                }

                if let notice {
                    VStack {
                        Spacer()
                        RequestMessageText(message: notice)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(MapPalette.ink)
                            .padding(.horizontal, 16)
                            .padding(.vertical, 12)
                            .background(MapPalette.lime, in: Capsule())
                            .padding(.bottom, 28)
                            .accessibilityAddTraits(.isStaticText)
                    }
                    .transition(.opacity)
                }
            }
            .accessibilityAction(named: "Next photo") { next() }
            .accessibilityAction(named: "Previous photo") { previous() }
        } else {
            VStack(spacing: 16) {
                HStack {
                    Spacer()
                    closeButton
                }
                .padding(.horizontal, 12)
                Spacer()
                if !loaded {
                    ProgressView("Loading photos…").tint(.white).foregroundStyle(.white)
                } else if let failure {
                    RequestMessageText(message: failure).foregroundStyle(.white).multilineTextAlignment(.center)
                    Button("Retry") { Task { await load(reset: true) } }
                        .foregroundStyle(MapPalette.lime)
                        .frame(minHeight: 44)
                } else {
                    Image(systemName: "photo.on.rectangle")
                        .font(.largeTitle)
                        .foregroundStyle(MapPalette.lime)
                        .accessibilityHidden(true)
                    Text("No photos of \(charger.label) yet.")
                        .foregroundStyle(.white)
                }
                Spacer()
            }
            .padding(.top, 8)
        }
    }

    private func photoView(_ photo: ChargerPhoto) -> some View {
        AsyncImage(url: photo.imageUrl, transaction: Transaction(animation: reduceMotion ? nil : .easeOut(duration: 0.15))) { phase in
            switch phase {
            case .success(let image):
                image.resizable().scaledToFit()
                    .onAppear { readyID = photo.id }
                    .accessibilityLabel("Photo \(index + 1) of \(photos.count) of \(charger.label)")
            case .failure:
                VStack(spacing: 10) {
                    Image(systemName: "exclamationmark.triangle").font(.title)
                    Text("This photo could not be loaded.")
                    Button("Next photo") { next() }.foregroundStyle(MapPalette.lime)
                }
                .foregroundStyle(.white)
            default:
                if photo.imageUrl == nil {
                    Text(photo.statusLabel ?? "Processing").foregroundStyle(.white)
                        .onAppear { readyID = photo.id }
                } else {
                    ProgressView().tint(.white)
                }
            }
        }
        .id(photo.id)
    }

    private var tapZones: some View {
        GeometryReader { geometry in
            HStack(spacing: 0) {
                Color.clear.contentShape(Rectangle())
                    .frame(width: geometry.size.width / 3)
                    .onTapGesture { previous() }
                    .onLongPressGesture(minimumDuration: 0.25, perform: {}, onPressingChanged: { held = $0 })
                Color.clear.contentShape(Rectangle())
                    .onTapGesture { next() }
                    .onLongPressGesture(minimumDuration: 0.25, perform: {}, onPressingChanged: { held = $0 })
            }
        }
        .accessibilityHidden(true)
    }

    private var progressBars: some View {
        HStack(spacing: 4) {
            ForEach(photos.indices, id: \.self) { position in
                GeometryReader { geometry in
                    Capsule().fill(Color.white.opacity(0.32))
                        .overlay(alignment: .leading) {
                            Capsule().fill(Color.white)
                                .frame(width: geometry.size.width * fill(for: position))
                        }
                }
                .frame(height: 3)
            }
        }
        .accessibilityHidden(true)
    }

    private func fill(for position: Int) -> Double {
        if position < index { return 1 }
        if position > index { return 0 }
        return progress
    }

    private func header(_ photo: ChargerPhoto) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                (photo.mine ? Text("Your photo · \(charger.label)") : Text(verbatim: charger.label))
                    .font(.subheadline.weight(.semibold))
                Text(contactTimestamp(photo.createdAt, locale: locale))
                    .font(.caption)
                    .foregroundStyle(.white.opacity(0.8))
            }
            .foregroundStyle(.white)
            if let label = photo.statusLabel {
                Text(label)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(MapPalette.ink)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(photo.status == "blocked" ? MapPalette.failure : MapPalette.occupied, in: Capsule())
            }
            Spacer()
            Menu {
                if photo.mine {
                    Button("Delete photo", systemImage: "trash", role: .destructive) { deleting = photo }
                } else if session.isSignedIn {
                    Button("Report photo", systemImage: "flag") { reporting = photo }
                    Button("Block author", systemImage: "hand.raised", role: .destructive) { blocking = photo }
                } else {
                    Button("Sign in to report or block", systemImage: "person.crop.circle") { showAuth = true }
                }
            } label: {
                Image(systemName: "ellipsis")
                    .font(.system(size: 17, weight: .bold))
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("Photo actions")
            .disabled(busy)
            closeButton
        }
    }

    private var closeButton: some View {
        Button { onClose(changed) } label: {
            Image(systemName: "xmark")
                .font(.system(size: 17, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("Close photos")
    }

    private var dismissDrag: some Gesture {
        DragGesture(minimumDistance: 24)
            .onChanged { value in
                guard value.translation.height > abs(value.translation.width) else { return }
                dragOffset = max(0, value.translation.height)
            }
            .onEnded { value in
                if value.translation.height > 120 && value.translation.height > abs(value.translation.width) {
                    onClose(changed)
                } else {
                    withAnimation(reduceMotion ? nil : .spring(duration: 0.25)) { dragOffset = 0 }
                }
            }
    }

    // MARK: Playback

    private struct TimerKey: Equatable {
        let index: Int
        let paused: Bool
    }

    private func advanceTimer() async {
        guard !paused, current != nil else { return }
        while !Task.isCancelled {
            do { try await Task.sleep(for: .seconds(Self.tick)) } catch { return }
            progress = min(1, progress + Self.tick / Self.duration)
            if progress >= 1 {
                next()
                return
            }
        }
    }

    private func next() {
        guard !photos.isEmpty else { return }
        if index + 1 < photos.count {
            show(index + 1)
        } else {
            onClose(changed)
        }
    }

    private func previous() {
        if index > 0 { show(index - 1) } else { progress = 0 }
    }

    private func show(_ position: Int) {
        index = position
        progress = 0
        if hasMore, position >= photos.count - 3 { Task { await loadMore() } }
    }

    // MARK: Network

    private func load(reset: Bool) async {
        failure = nil
        do {
            let page = try await ChargerPhotoAPI.page(session: session, station: stationID, charger: charger.id, before: nil)
            try Task.checkCancellation()
            photos = page
            hasMore = page.count == ChargerPhotoAPI.pageSize
            if reset || !photos.indices.contains(index) {
                index = 0
                progress = 0
            }
        } catch {
            if !Task.isCancelled { failure = authMessage(error) }
        }
        loaded = true
    }

    private func loadMore() async {
        guard hasMore, !loadingMore, let last = photos.last else { return }
        loadingMore = true
        defer { loadingMore = false }
        do {
            let page = try await ChargerPhotoAPI.page(session: session, station: stationID, charger: charger.id, before: last.id)
            let existing = Set(photos.map(\.id))
            photos.append(contentsOf: page.filter { !existing.contains($0.id) })
            hasMore = page.count == ChargerPhotoAPI.pageSize
        } catch {
            // Keep the photos already shown; the next advance retries.
        }
    }

    private func report(_ photo: ChargerPhoto, reason: PhotoReportReason) async {
        await perform {
            try await ChargerPhotoAPI.report(photo, reason: reason, session: session)
            show(message: .localized("Thanks. We will review this photo."))
        }
    }

    private func block(_ photo: ChargerPhoto) async {
        await perform {
            try await ChargerPhotoAPI.blockAuthor(of: photo, session: session)
            changed = true
            await load(reset: true)
            show(message: .localized("Author blocked. Their photos are hidden."))
        }
    }

    private func delete(_ photo: ChargerPhoto) async {
        await perform {
            try await ChargerPhotoAPI.delete(photo, session: session)
            changed = true
            photos.removeAll { $0.id == photo.id }
            if !photos.indices.contains(index) { index = max(0, photos.count - 1) }
            progress = 0
            show(message: .localized("Photo deleted."))
        }
    }

    private func perform(_ action: () async throws -> Void) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        do { try await action() } catch {
            show(message: authMessage(error))
        }
    }

    private func show(message: RequestMessage) {
        let id = UUID()
        noticeID = id
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { notice = message }
        Task {
            try? await Task.sleep(for: .seconds(2.5))
            withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) {
                if noticeID == id { notice = nil }
            }
        }
    }
}
