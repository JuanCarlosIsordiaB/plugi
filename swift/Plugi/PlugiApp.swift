import AuthenticationServices
import GoogleSignIn
import SwiftUI

@main
struct PlugiApp: App {
    @AppStorage("plugi.language") private var language = AppLanguage.spanish
    @StateObject private var session = AuthSession()
    @StateObject private var favorites = FavoritesStore()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            PlugiHome(session: session, language: $language)
                .environmentObject(session)
                .environmentObject(favorites)
                .environment(\.locale, language.locale)
                .task { await session.restore() }
                .task(id: session.isSignedIn) { await favorites.load(session: session) }
                .onOpenURL { url in
                    if GoogleSignInSetup.handles(url) { _ = GIDSignIn.sharedInstance.handle(url) }
                }
                .onChange(of: scenePhase) { _, phase in
                    if phase == .active { Task { await session.checkAppleCredential() } }
                }
                .onReceive(NotificationCenter.default.publisher(for: ASAuthorizationAppleIDProvider.credentialRevokedNotification)) { _ in
                    Task { await session.checkAppleCredential() }
                }
                .preferredColorScheme(.light)
        }
    }
}

private struct PlugiHome: View {
    @ObservedObject var session: AuthSession
    @Binding var language: AppLanguage
    @State private var messagesOpen = false
    @State private var guideOpen = false
    @State private var settingsOpen = false
    @State private var destination: HomeDestination?
    @State private var mapRevision = 0
    @State private var headerHeight: CGFloat = 0

    var body: some View {
        ZStack {
            StationMapView(
                onReport: { station, charger in destination = .report(station, charger) },
                onProposal: { destination = .proposal },
                refreshRevision: mapRevision,
                headerHeight: headerHeight
            )
            .opacity(messagesOpen ? 0 : 1)
            .allowsHitTesting(!messagesOpen)
            .accessibilityHidden(messagesOpen)

            if messagesOpen {
                NavigationStack {
                    AccountAccess(session: session) {
                        InboxView(session: session)
                    }
                }
                .padding(.top, headerHeight)
            }
        }
        .overlay(alignment: .top) {
            header
                .onGeometryChange(for: CGFloat.self) { geometry in
                    geometry.size.height
                } action: { height in
                    headerHeight = height
                }
        }
        .foregroundStyle(MapPalette.ink)
        .background(MapPalette.paper)
        .tint(MapPalette.green)
        .sheet(isPresented: $guideOpen) {
            ChargingGuideView()
        }
        .sheet(item: $destination, onDismiss: { session.finishVehicleSetup() }) { route in
            NavigationStack {
                destinationView(route)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) {
                            Button("Close") { destination = nil }
                        }
                    }
            }
            .id(route.navigationID(sessionID: session.sessionID))
            .tint(MapPalette.green)
        }
    }

    private var header: some View {
        let frame = RoundedRectangle(cornerRadius: 14, style: .continuous)

        return HStack(spacing: 6) {
            Button {
                if destination == nil { session.finishVehicleSetup() }
                messagesOpen = false
            } label: {
                HStack(spacing: 8) {
                    if messagesOpen {
                        Image(systemName: "chevron.backward")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(MapPalette.green)
                    }
                    Image(systemName: "bolt")
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(MapPalette.green)
                        .frame(width: 34, height: 34)
                        .background(MapPalette.lime, in: RoundedRectangle(cornerRadius: 10))
                    Text("Plugi")
                        .font(.system(.title2, design: .default).weight(.bold))
                        .tracking(-1)
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)
                }
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
            }
            .accessibilityLabel(messagesOpen ? "Back to map" : "Plugi home")
            Spacer(minLength: 8)
            navigationButton(
                "Messages",
                icon: messagesOpen ? "bubble.left.fill" : "bubble.left",
                selected: messagesOpen
            ) { messagesOpen = true }
            navigationButton("Charging guide", icon: "questionmark", selected: false) {
                guideOpen = true
            }
            .accessibilityIdentifier("charging-guide.open")
            navigationButton(
                session.isSignedIn ? "Account" : "Sign in",
                icon: "person.crop.circle",
                selected: false
            ) {
                if messagesOpen { session.finishVehicleSetup() }
                destination = .account
            }
            .accessibilityIdentifier("account.open")
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 10)
        .padding(.vertical, 4)
        .background {
            frame
                .fill(.thinMaterial)
                .overlay {
                    frame.fill(
                        LinearGradient(
                            colors: [MapPalette.surface.opacity(0.40), MapPalette.wash.opacity(0.50)],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                }
                .overlay {
                    frame.strokeBorder(MapPalette.green.opacity(0.18), lineWidth: 1)
                }
                .shadow(color: MapPalette.green.opacity(0.12), radius: 5, y: 2)
                .allowsHitTesting(false)
        }
        .padding(.horizontal, 12)
        .padding(.top, 6)
        .padding(.bottom, 8)
    }

    private func navigationButton(_ title: LocalizedStringKey, icon: String, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 20, weight: .medium))
                .foregroundStyle(selected ? MapPalette.ink : MapPalette.green)
                .frame(width: 36, height: 36)
                .background(selected ? MapPalette.lime : MapPalette.wash, in: Circle())
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(title)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    @ViewBuilder
    private func destinationView(_ route: HomeDestination) -> some View {
        switch route {
        case .report(let station, let charger):
            ChargerReportView(session: session, stationID: station, charger: charger) { mapRevision += 1 }
        case .account:
            AccountAccess(session: session, onOpenSettings: { settingsOpen = true }) {
                AccountHomeView(session: session, onOpenSettings: { settingsOpen = true })
            }
            .sheet(isPresented: $settingsOpen) {
                SettingsView(language: $language)
                    .environment(\.locale, language.locale)
                    .tint(MapPalette.green)
                    .presentationDetents([.medium, .large])
            }
        case .proposal:
            AccountAccess(session: session) {
                NewProposalView(session: session)
            }
        }
    }
}

struct AccountSettingsButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text("Settings")
                .font(.subheadline.weight(.semibold))
                .padding(.horizontal, 12)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(MapPalette.green)
        .accessibilityIdentifier("settings.open")
    }
}

private struct SettingsView: View {
    @Binding var language: AppLanguage
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section("Language") {
                    ForEach(AppLanguage.allCases, id: \.self) { option in
                        Button {
                            language = option
                        } label: {
                            HStack {
                                Text(verbatim: option.name)
                                Spacer()
                                if language == option {
                                    Image(systemName: "checkmark")
                                        .foregroundStyle(MapPalette.green)
                                        .accessibilityHidden(true)
                                }
                            }
                            .frame(minHeight: 44)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(language == option ? .isSelected : [])
                        .accessibilityIdentifier("language.\(option.rawValue)")
                        .plugiRowStyle()
                    }
                }
            }
            .navigationTitle("Settings")
            .plugiFormStyle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                        .accessibilityIdentifier("settings.close")
                }
            }
        }
    }
}

private enum HomeDestination: Identifiable {
    case account
    case proposal
    case report(UUID, Charger)

    var id: String {
        switch self {
        case .account: "account"
        case .proposal: "proposal"
        case .report(let station, let charger): "\(station)-\(charger.id)"
        }
    }

    func navigationID(sessionID: UUID) -> String {
        if case .report = self { return id }
        return sessionID.uuidString
    }
}

private struct AccountHomeView: View {
    @ObservedObject var session: AuthSession
    let onOpenSettings: () -> Void

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                NavigationLink {
                    VehiclesView(session: session)
                } label: {
                    actionLabel("My vehicles", subtitle: "Manage your EV profile and registrations.",
                                icon: "car.side.fill", accent: MapPalette.lime, ink: MapPalette.green)
                }

                NavigationLink {
                    ProposalsView(session: session)
                } label: {
                    actionLabel("My proposals", subtitle: "Suggest a station and track its review.",
                                icon: "mappin.circle.fill", accent: MapPalette.occupied, ink: MapPalette.occupiedText)
                }

                NavigationLink {
                    DriverContactView(session: session)
                } label: {
                    actionLabel("Contact a driver", subtitle: "Look up a plate or VIN to send a message.",
                                icon: "bubble.left.and.bubble.right.fill", accent: MapPalette.available, ink: MapPalette.green)
                }

                NavigationLink {
                    AccountView(session: session)
                } label: {
                    actionLabel("Profile and security", subtitle: "Edit your profile and manage sign-in.",
                                icon: "person.crop.circle", accent: MapPalette.wash, ink: MapPalette.muted)
                }
                .padding(.top, 8)

                AccountSettingsButton(action: onOpenSettings)
                HStack(spacing: 20) {
                    Link("Help and support", destination: PlugiLinks.support)
                    Link("Privacy policy", destination: PlugiLinks.privacy)
                }
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(MapPalette.green)
                .frame(minHeight: 44)
                .padding(.top, 8)
            }
            .frame(maxWidth: 500)
            .padding(.horizontal, 20)
            .padding(.top, 18)
            .padding(.bottom, 28)
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(AccountLinkStyle())
        .background(MapPalette.paper)
        .navigationTitle("Account")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func actionLabel(_ title: LocalizedStringKey, subtitle: LocalizedStringKey, icon: String, accent: Color, ink: Color) -> some View {
        let shape = RoundedRectangle(cornerRadius: 18)
        return HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 21, weight: .medium))
                .foregroundStyle(ink)
                .frame(width: 46, height: 46)
                .background(accent, in: RoundedRectangle(cornerRadius: 12))
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 4) {
                Text(title)
                    .font(.headline)
                    .foregroundStyle(MapPalette.ink)
                Text(subtitle)
                    .font(.subheadline)
                    .foregroundStyle(MapPalette.muted)
            }
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)

            Image(systemName: "arrow.forward")
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(ink)
                .accessibilityHidden(true)
        }
        .multilineTextAlignment(.leading)
        .padding(14)
        .background(MapPalette.surface, in: shape)
        .overlay { shape.strokeBorder(MapPalette.line, lineWidth: 1).allowsHitTesting(false) }
        .contentShape(shape)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title)
        .accessibilityHint(subtitle)
    }

    private struct AccountLinkStyle: ButtonStyle {
        @Environment(\.accessibilityReduceMotion) private var reduceMotion

        func makeBody(configuration: Configuration) -> some View {
            configuration.label
                .opacity(configuration.isPressed ? 0.8 : 1)
                .scaleEffect(configuration.isPressed && !reduceMotion ? 0.98 : 1)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.16), value: configuration.isPressed)
        }
    }
}

extension View {
    func plugiFormStyle() -> some View {
        scrollContentBackground(.hidden)
            .background(MapPalette.paper)
            .foregroundStyle(MapPalette.ink)
            .tint(MapPalette.green)
            .navigationBarTitleDisplayMode(.inline)
    }

    func plugiRowStyle() -> some View {
        listRowBackground(MapPalette.surface)
    }
}


private enum AppLanguage: String, CaseIterable {
    case spanish = "es"
    case english = "en"

    var locale: Locale {
        switch self {
        case .english: Locale(identifier: "en_US")
        case .spanish: Locale(identifier: "es_MX")
        }
    }

    var name: String {
        switch self {
        case .english: "English"
        case .spanish: "Español"
        }
    }
}

func appLocalizationBundle(for locale: Locale, in bundle: Bundle = .main) -> Bundle? {
    guard let languageCode = locale.language.languageCode?.identifier,
          let url = bundle.url(forResource: languageCode, withExtension: "lproj") else { return nil }
    return Bundle(url: url)
}

/// Resolves copy for editable defaults when a binding needs a plain string.
func appString(_ value: String.LocalizationValue, locale: Locale, in bundle: Bundle = .main) -> String {
    String(localized: value, bundle: appLocalizationBundle(for: locale, in: bundle) ?? bundle, locale: locale)
}

enum RequestMessage {
    case localized(LocalizedStringKey)
    case server(String)
}

struct RequestMessageText: View {
    let message: RequestMessage
    @Environment(\.locale) private var locale

    var body: some View {
        switch message {
        case .localized(let key):
            Text(key)
        case .server(let description):
            Text(verbatim: localizedAPIError(description, locale: locale))
        }
    }
}
