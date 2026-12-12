import ImageIO
import SwiftUI

struct ChargingGuideView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.scenePhase) private var scenePhase
    @AccessibilityFocusState private var headingFocused: Bool
    @State private var step = 0

    private static let cards = [
        GuideCard(
            title: "Find an available charger",
            detail: "Before you leave, check the map in Plugi for a station with an available charger.",
            artwork: "plug-onboarding-01-estacion-libre-mirada"
        ),
        GuideCard(
            title: "Report the charger status",
            detail: "When you arrive, open the station, choose the charger, and report whether it’s available, occupied, or out of service.",
            artwork: "plug-onboarding-02-estado-mirada"
        ),
        GuideCard(
            title: "Set your charging timer",
            detail: "When you report a charger as occupied, set how long you plan to charge so other drivers know when it may be available.",
            artwork: "plug-onboarding-03-timer-mirada"
        ),
        GuideCard(
            title: "Ask when the driver will finish",
            detail: "In Messages, start a new message and enter the Mexican plate or VIN. If the driver registered the vehicle for messages in Plugi, you can ask when they’ll finish. If your iPhone offers Scan Text, you can use it to fill the field.",
            artwork: "plug-onboarding-04-mensaje-mirada"
        )
    ]

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollViewReader { scroll in
                    ScrollView {
                        card(Self.cards[step])
                            .id(step)
                            .padding(16)
                            .frame(maxWidth: 520)
                            .frame(maxWidth: .infinity)
                    }
                    .onChange(of: step) { _, newStep in
                        scroll.scrollTo(newStep, anchor: .top)
                        headingFocused = true
                    }
                }
                controls
            }
            .background(MapPalette.paper)
            .foregroundStyle(MapPalette.ink)
            .tint(MapPalette.green)
            .navigationTitle("Charging guide")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                        .accessibilityIdentifier("charging-guide.close")
                }
            }
        }
    }

    private func card(_ card: GuideCard) -> some View {
        let shape = RoundedRectangle(cornerRadius: 22)
        return VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 5) {
                    ForEach(Self.cards.indices, id: \.self) { index in
                        Capsule()
                            .fill(index <= step ? MapPalette.green : MapPalette.line)
                            .frame(height: 4)
                    }
                }
                .accessibilityHidden(true)

                Text("Step \(step + 1) of \(Self.cards.count)")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(MapPalette.green)

                Text(card.title)
                    .font(.title2.bold())
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityFocused($headingFocused)
                    .accessibilityIdentifier("charging-guide.heading")
            }

            GuideArtwork(
                name: card.artwork,
                playsAnimation: !reduceMotion && scenePhase == .active
            )
            .aspectRatio(3.0 / 2.0, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: 14))
            .accessibilityHidden(true)

            Text(card.detail)
                .font(.body)
                .foregroundStyle(MapPalette.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(MapPalette.surface, in: shape)
        .overlay { shape.strokeBorder(MapPalette.line).allowsHitTesting(false) }
    }

    private var controls: some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(spacing: 8))
            : AnyLayout(HStackLayout(spacing: 10))
        let isLast = step == Self.cards.count - 1

        return layout {
            if step > 0 {
                Button {
                    headingFocused = false
                    step -= 1
                } label: {
                    Text("Back")
                        .chargingGuideButton(background: MapPalette.wash, foreground: MapPalette.green)
                }
                .accessibilityIdentifier("charging-guide.back")
            }

            Button {
                if isLast {
                    dismiss()
                } else {
                    headingFocused = false
                    step += 1
                }
            } label: {
                Text(isLast ? "Done" : "Next")
                    .chargingGuideButton(background: MapPalette.lime, foreground: MapPalette.ink)
            }
            .accessibilityIdentifier(isLast ? "charging-guide.done" : "charging-guide.next")
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .frame(maxWidth: 520)
        .frame(maxWidth: .infinity)
        .background(MapPalette.paper)
        .overlay(alignment: .top) { Divider() }
    }
}

private struct GuideCard {
    let title: LocalizedStringKey
    let detail: LocalizedStringKey
    let artwork: String
}

private extension Text {
    func chargingGuideButton(background: Color, foreground: Color) -> some View {
        font(.headline)
            .multilineTextAlignment(.center)
            .foregroundStyle(foreground)
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(background, in: RoundedRectangle(cornerRadius: 12))
            .contentShape(Rectangle())
    }
}

private struct GuideArtwork: View {
    let name: String
    let playsAnimation: Bool
    @State private var image: CGImage?

    var body: some View {
        ZStack {
            Color.clear
            if let image {
                Image(decorative: image, scale: 1)
                    .resizable()
                    .scaledToFit()
            }
        }
        .task(id: playsAnimation) {
            // Keep the current frame when playback stops.
            guard playsAnimation || image == nil else { return }
            guard let url = Bundle.main.url(forResource: name, withExtension: "png") else { return }
            let animation = GuideAnimation(url: url)
            let clock = ContinuousClock()
            var deadline = clock.now

            repeat {
                guard !Task.isCancelled, let frame = await animation.nextFrame() else { return }
                do {
                    try await clock.sleep(until: deadline)
                } catch {
                    return
                }
                guard !Task.isCancelled else { return }
                image = frame.image
                deadline = clock.now.advanced(by: .seconds(frame.delay))
            } while playsAnimation
        }
    }
}

private actor GuideAnimation {
    struct Frame {
        let image: CGImage
        let delay: Double
    }

    private let url: URL
    private lazy var source = CGImageSourceCreateWithURL(url as CFURL, nil)
    private var index = 0

    init(url: URL) {
        self.url = url
    }

    func nextFrame() -> Frame? {
        guard let source else { return nil }
        let options = [kCGImageSourceShouldCacheImmediately: true] as CFDictionary
        guard let image = CGImageSourceCreateImageAtIndex(source, index, options) else { return nil }
        let properties = CGImageSourceCopyPropertiesAtIndex(source, index, nil) as? [CFString: Any]
        let png = properties?[kCGImagePropertyPNGDictionary] as? [CFString: Any]
        let delay = png?[kCGImagePropertyAPNGUnclampedDelayTime] as? Double
            ?? png?[kCGImagePropertyAPNGDelayTime] as? Double
            ?? 0.1
        index = (index + 1) % CGImageSourceGetCount(source)
        return Frame(image: image, delay: max(delay, 0.02))
    }
}
