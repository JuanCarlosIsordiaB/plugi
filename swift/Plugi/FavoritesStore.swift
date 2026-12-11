import SwiftUI

@MainActor
final class FavoritesStore: ObservableObject {
    @Published private(set) var ids: Set<UUID> = []

    func isFavorite(_ id: UUID) -> Bool { ids.contains(id) }

    func toggle(_ id: UUID, session: AuthSession) async throws {
        guard session.isSignedIn else { return }
        let wasFav = ids.contains(id)
        if wasFav { ids.remove(id) } else { ids.insert(id) }
        do {
            if wasFav {
                let _: APIEmpty = try await session.authorized(
                    "DELETE", "/stations/\(id.uuidString.lowercased())/favorite")
            } else {
                let _: APIEmpty = try await session.authorized(
                    "POST", "/stations/\(id.uuidString.lowercased())/favorite")
            }
        } catch {
            if wasFav { ids.insert(id) } else { ids.remove(id) }
            throw error
        }
    }

    func load(session: AuthSession) async {
        guard session.isSignedIn else { ids = []; return }
        do {
            struct StationID: Decodable { let id: UUID }
            let list: [StationID] = try await session.authorized("GET", "/stations/favorites")
            ids = Set(list.map(\.id))
        } catch {}
    }
}
