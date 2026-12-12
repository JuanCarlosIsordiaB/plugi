import Foundation
import ImageIO
import SwiftUI
import UIKit
import UniformTypeIdentifiers

// MARK: - Contract models (docs/api/charger-photos.md)

/// What a photo shows: one charger, or the station as a whole when `chargerID` is nil.
struct PhotoSubject: Identifiable, Equatable, Sendable {
    let stationID: UUID
    let chargerID: UUID?
    let label: String

    var id: UUID { chargerID ?? stationID }
}

struct ChargerPhoto: Decodable, Identifiable, Equatable, Sendable {
    let id: UUID
    /// Nil for station photos.
    let chargerId: UUID?
    let stationId: UUID
    let status: String
    let imageUrl: URL?
    let thumbnailUrl: URL?
    let width: Int?
    let height: Int?
    let createdAt: String
    let mine: Bool

    var isPublished: Bool { status == "published" }

    /// Author-only states. Non-authors only ever receive published photos.
    var statusLabel: LocalizedStringKey? {
        switch status {
        case "processing": "Processing"
        case "held": "In review"
        case "blocked": "Not shown"
        case "hidden": "Removed"
        default: nil
        }
    }
}

private struct ChargerPhotoPage: Decodable {
    let photos: [ChargerPhoto]
}

private struct PhotoUploadTicket: Decodable {
    let photoId: UUID
    let uploadUrl: URL
    let uploadHeaders: [String: String]
}

enum PhotoReportReason: String, CaseIterable, Identifiable {
    case abuse, spam, inappropriate, privacy, other

    var id: String { rawValue }

    var title: LocalizedStringKey {
        switch self {
        case .abuse: "Abuse or harassment"
        case .spam: "Spam"
        case .inappropriate: "Inappropriate content"
        case .privacy: "Shows private information"
        case .other: "Something else"
        }
    }
}

enum ChargerPhotoAPI {
    static let pageSize = 30
    static let termsVersion = "photos-2026-12"

    static func photosPath(station: UUID, charger: UUID?) -> String {
        let base = "stations/\(station.uuidString.lowercased())"
        guard let charger else { return base + "/photos" }
        return base + "/chargers/\(charger.uuidString.lowercased())/photos"
    }

    /// Signed-in viewers also receive their own non-published photos and exclude authors they blocked.
    @MainActor
    static func page(session: AuthSession, subject: PhotoSubject, before: UUID?) async throws -> [ChargerPhoto] {
        let path = photosPath(station: subject.stationID, charger: subject.chargerID)
        let query = before.map { [URLQueryItem(name: "before", value: $0.uuidString.lowercased())] } ?? []
        let page: ChargerPhotoPage
        if session.isSignedIn {
            page = try await session.authorized("GET", path, query: query)
        } else {
            page = try await APIClient().send("GET", path, query: query, expected: [200])
        }
        return page.photos
    }

    @MainActor
    static func delete(_ photo: ChargerPhoto, session: AuthSession) async throws {
        let path = photosPath(station: photo.stationId, charger: photo.chargerId) + "/\(photo.id.uuidString.lowercased())"
        let _: APIEmpty = try await session.authorized("DELETE", path)
    }

    @MainActor
    static func report(_ photo: ChargerPhoto, reason: PhotoReportReason, session: AuthSession) async throws {
        let _: APIEmpty = try await session.authorized("POST", "photos/\(photo.id.uuidString.lowercased())/reports",
            body: ["reason": reason.rawValue])
    }

    @MainActor
    static func blockAuthor(of photo: ChargerPhoto, session: AuthSession) async throws {
        let _: APIEmpty = try await session.authorized("POST", "photos/\(photo.id.uuidString.lowercased())/block-author")
    }

    @MainActor
    static func acceptTerms(session: AuthSession) async throws {
        let _: APIEmpty = try await session.authorized("POST", "account/terms", body: ["version": termsVersion])
    }

    /// Requests a presigned upload, sends the bytes without Plugi credentials, then completes the photo.
    @MainActor
    static func upload(
        _ jpeg: Data,
        session: AuthSession,
        station: UUID,
        charger: UUID?,
        progress: @escaping @MainActor (Double) -> Void
    ) async throws -> ChargerPhoto {
        let base = photosPath(station: station, charger: charger)
        let ticket: PhotoUploadTicket
        do {
            ticket = try await session.authorized("POST", base + "/uploads",
                body: UploadRequest(contentType: "image/jpeg", bytes: jpeg.count))
        } catch APIError.status(let code, let message) {
            throw PhotoUploadError(status: code, message: message)
        }
        try Task.checkCancellation()

        var request = URLRequest(url: ticket.uploadUrl, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 60)
        request.httpMethod = "PUT"
        for (name, value) in ticket.uploadHeaders {
            // URLSession owns Content-Length and sets it from the body, which is the declared size.
            if name.caseInsensitiveCompare("Content-Length") == .orderedSame { continue }
            request.setValue(value, forHTTPHeaderField: name)
        }
        let delegate = UploadProgressDelegate { fraction in
            Task { @MainActor in progress(fraction) }
        }
        let (_, response) = try await uploadSession.upload(for: request, from: jpeg, delegate: delegate)
        guard let http = response as? HTTPURLResponse else { throw APIError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else {
            throw PhotoUploadError(status: http.statusCode == 413 ? 413 : 503, message: "")
        }
        progress(1)
        try Task.checkCancellation()

        do {
            return try await session.authorized("POST", base + "/\(ticket.photoId.uuidString.lowercased())/complete")
        } catch APIError.status(let code, let message) {
            throw PhotoUploadError(status: code, message: message)
        }
    }

    /// Storage uploads never carry Plugi cookies, cache entries, or credentials.
    private static let uploadSession: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCredentialStorage = nil
        return URLSession(configuration: configuration)
    }()

    private struct UploadRequest: Encodable {
        let contentType: String
        let bytes: Int
    }
}

/// The description is an English server-style message, translated through the APIErrors table when shown.
struct PhotoUploadError: Error, Equatable, CustomStringConvertible {
    let status: Int
    let message: String

    var termsRequired: Bool { status == 428 }

    var description: String {
        switch status {
        case 401: "Sign in again to add a photo."
        case 403: "Photo uploads are not available for this account."
        case 413: "This photo is too large. Choose a smaller photo."
        case 428: "Accept the photo guidelines to continue."
        case 429: "You reached the photo limit for today. Try again later."
        case 503: "Photo storage is unavailable right now. Try again later."
        default: message.isEmpty ? "The photo could not be uploaded. Try again." : message
        }
    }
}

private final class UploadProgressDelegate: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private let onProgress: @Sendable (Double) -> Void

    init(onProgress: @escaping @Sendable (Double) -> Void) {
        self.onProgress = onProgress
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64,
                    totalBytesSent: Int64, totalBytesExpectedToSend: Int64) {
        guard totalBytesExpectedToSend > 0 else { return }
        onProgress(min(1, Double(totalBytesSent) / Double(totalBytesExpectedToSend)))
    }
}

/// Outcome copy shown after `complete`.
func photoOutcomeMessage(_ photo: ChargerPhoto) -> (text: LocalizedStringKey, isError: Bool) {
    switch photo.status {
    case "published": ("Photo added. Thanks for helping other drivers.", false)
    case "held": ("Your photo is waiting for review. It appears for others after it is approved.", false)
    case "blocked": ("This photo did not pass our content check, so it will not be shown.", true)
    default: ("Your photo is still processing.", false)
    }
}

// MARK: - On-device preparation

/// A re-encoded JPEG whose original EXIF, GPS, and other metadata never leave the device.
struct PreparedPhoto: Identifiable, Equatable {
    let id = UUID()
    let jpeg: Data
    let preview: UIImage

    static func == (lhs: PreparedPhoto, rhs: PreparedPhoto) -> Bool { lhs.id == rhs.id }
}

enum PhotoPreparationError: Error {
    case unreadable
}

enum PhotoEncoder {
    static let maxDimension = 2048
    static let quality = 0.85
    static let maxBytes = 10_485_760

    /// Decodes any ImageIO format, applies orientation, downsamples, and writes a JPEG without metadata.
    static func prepare(_ data: Data) async throws -> PreparedPhoto {
        try await Task.detached(priority: .userInitiated) {
            try encode(data)
        }.value
    }

    private static func encode(_ data: Data) throws -> PreparedPhoto {
        let sourceOptions = [kCGImageSourceShouldCache: false] as CFDictionary
        guard let source = CGImageSourceCreateWithData(data as CFData, sourceOptions) else {
            throw PhotoPreparationError.unreadable
        }
        let thumbnailOptions = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: maxDimension,
        ] as CFDictionary
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, thumbnailOptions) else {
            throw PhotoPreparationError.unreadable
        }

        var compression = quality
        while true {
            let output = NSMutableData()
            guard let destination = CGImageDestinationCreateWithData(output, UTType.jpeg.identifier as CFString, 1, nil) else {
                throw PhotoPreparationError.unreadable
            }
            // Only the pixel data and compression quality are written; no source properties are copied.
            CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality: compression] as CFDictionary)
            guard CGImageDestinationFinalize(destination) else { throw PhotoPreparationError.unreadable }
            if output.length <= maxBytes || compression <= 0.4 {
                guard output.length <= maxBytes else { throw PhotoPreparationError.unreadable }
                return PreparedPhoto(jpeg: output as Data, preview: UIImage(cgImage: image))
            }
            compression -= 0.15
        }
    }
}

// MARK: - Terms

struct PhotoTermsSheet: View {
    let onAccept: () async throws -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var busy = false
    @State private var failure: RequestMessage?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Image(systemName: "camera.badge.ellipsis")
                        .font(.title2.weight(.semibold))
                        .foregroundStyle(MapPalette.green)
                        .frame(width: 48, height: 48)
                        .background(MapPalette.lime, in: RoundedRectangle(cornerRadius: 14))
                        .accessibilityHidden(true)
                    Text("Photo guidelines")
                        .font(.title2.bold())
                        .accessibilityAddTraits(.isHeader)
                    Text("Photos show other drivers what a station or charger looks like. Before you share, agree to these guidelines.")
                        .foregroundStyle(MapPalette.muted)
                    VStack(alignment: .leading, spacing: 12) {
                        guideline("bolt.car", "Photograph the station or charger, its connectors, or its signage.")
                        guideline("person.crop.circle.badge.xmark", "Do not include people, faces, license plates, or other private information.")
                        guideline("hand.raised", "No offensive, sexual, violent, or misleading content. There is no tolerance for objectionable content or abusive users.")
                        guideline("flag", "Anyone can report a photo or block its author. We review reports and remove content and accounts that break these rules.")
                        guideline("location.slash", "Plugi removes location and camera details from your photo before it is uploaded.")
                    }
                    if let failure { ContactFeedback(text: failure, isError: true) }
                    Button {
                        Task { await accept() }
                    } label: {
                        HStack(spacing: 8) {
                            if busy { ProgressView().tint(MapPalette.surface) }
                            Text(busy ? "Saving…" : "Agree and continue")
                        }
                    }
                    .buttonStyle(AccountPrimaryButtonStyle())
                    .disabled(busy)
                }
                .padding(20)
                .frame(maxWidth: 500)
                .frame(maxWidth: .infinity)
            }
            .background(MapPalette.paper)
            .foregroundStyle(MapPalette.ink)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
            }
        }
        .tint(MapPalette.green)
        .interactiveDismissDisabled(busy)
    }

    private func guideline(_ icon: String, _ text: LocalizedStringKey) -> some View {
        Label {
            Text(text).font(.subheadline)
        } icon: {
            Image(systemName: icon).foregroundStyle(MapPalette.green)
        }
    }

    private func accept() async {
        busy = true
        failure = nil
        defer { busy = false }
        do {
            try await onAccept()
            dismiss()
        } catch {
            failure = authMessage(error)
        }
    }
}

// MARK: - Standalone add-photo flow (station heading and charger cards)

/// Camera first, then upload with progress and the moderation outcome.
struct AddPhotoFlow: View {
    @ObservedObject var session: AuthSession
    let subject: PhotoSubject
    let onFinish: (_ changed: Bool) -> Void

    @State private var prepared: PreparedPhoto?
    @State private var progress = 0.0
    @State private var uploading = false
    @State private var result: ChargerPhoto?
    @State private var failure: RequestMessage?
    @State private var showTerms = false
    @State private var uploadTask: Task<Void, Never>?

    var body: some View {
        Group {
            if let prepared {
                review(prepared)
            } else {
                PhotoCaptureView(onUse: { photo in
                    prepared = photo
                    startUpload(photo)
                }, onCancel: { onFinish(false) })
            }
        }
        .sheet(isPresented: $showTerms) {
            PhotoTermsSheet {
                try await ChargerPhotoAPI.acceptTerms(session: session)
                if let prepared { startUpload(prepared) }
            }
        }
        .onDisappear { uploadTask?.cancel() }
    }

    private func review(_ photo: PreparedPhoto) -> some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Image(uiImage: photo.preview)
                        .resizable()
                        .scaledToFit()
                        .frame(maxWidth: .infinity, maxHeight: 420)
                        .clipShape(RoundedRectangle(cornerRadius: 18))
                        .accessibilityLabel("Selected photo")

                    Text(verbatim: subject.label).font(.headline)

                    if uploading {
                        VStack(alignment: .leading, spacing: 6) {
                            ProgressView(value: progress)
                                .tint(MapPalette.green)
                            Text(progress < 1 ? "Uploading photo… \(Int(progress * 100))%" : "Checking photo…")
                                .font(.subheadline)
                                .foregroundStyle(MapPalette.muted)
                        }
                        .accessibilityElement(children: .combine)
                    }
                    if let result {
                        let outcome = photoOutcomeMessage(result)
                        ContactFeedback(text: outcome.text, isError: outcome.isError)
                        Button("Done") { onFinish(true) }
                            .buttonStyle(AccountPrimaryButtonStyle())
                    }
                    if let failure {
                        ContactFeedback(text: failure, isError: true)
                        Button("Try again") { startUpload(photo) }
                            .buttonStyle(AccountPrimaryButtonStyle())
                        Button("Choose another photo") {
                            self.failure = nil
                            prepared = nil
                        }
                        .frame(maxWidth: .infinity, minHeight: 44)
                    }
                }
                .padding(20)
                .frame(maxWidth: 500)
                .frame(maxWidth: .infinity)
            }
            .background(MapPalette.paper)
            .foregroundStyle(MapPalette.ink)
            .navigationTitle("Add photo")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(result == nil ? "Cancel" : "Close") {
                        uploadTask?.cancel()
                        onFinish(result != nil)
                    }
                }
            }
        }
        .tint(MapPalette.green)
        // The camera screen prefers dark; the review screen uses the app's light palette.
        .preferredColorScheme(.light)
    }

    private func startUpload(_ photo: PreparedPhoto) {
        guard !uploading else { return }
        uploading = true
        failure = nil
        progress = 0
        uploadTask = Task {
            defer { uploading = false }
            do {
                result = try await ChargerPhotoAPI.upload(photo.jpeg, session: session, station: subject.stationID,
                                                          charger: subject.chargerID) { progress = $0 }
            } catch let error as PhotoUploadError where error.termsRequired {
                failure = authMessage(error)
                showTerms = true
            } catch is CancellationError {
            } catch {
                if !Task.isCancelled { failure = authMessage(error) }
            }
        }
    }
}
