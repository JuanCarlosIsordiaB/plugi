import AVFoundation
import PhotosUI
import SwiftUI
import UIKit

/// Owns the capture session. All session work runs on a private serial queue; published state changes on the main queue.
final class CameraController: NSObject, ObservableObject, @unchecked Sendable {
    enum Availability: Equatable { case starting, running, unavailable, denied }

    @Published private(set) var availability = Availability.starting
    @Published private(set) var flashMode = AVCaptureDevice.FlashMode.off
    @Published private(set) var flashAvailable = false
    @Published private(set) var canFlip = false
    @Published private(set) var capturing = false

    let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "plugi.camera.session")
    private let output = AVCapturePhotoOutput()
    private var input: AVCaptureDeviceInput?
    private var configured = false
    private var completion: ((Data?) -> Void)?

    func start() {
        // Without a camera (for example in Simulator) never ask for camera access.
        guard AVCaptureDevice.default(for: .video) != nil else {
            publish { $0.availability = .unavailable }
            return
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            run()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                guard let self else { return }
                if granted { self.run() } else { self.publish { $0.availability = .denied } }
            }
        default:
            publish { $0.availability = .denied }
        }
    }

    func stop() {
        queue.async { [session] in
            if session.isRunning { session.stopRunning() }
        }
    }

    func toggleFlash() {
        flashMode = flashMode == .off ? .on : .off
    }

    func flip() {
        queue.async { [weak self] in
            guard let self, let current = self.input else { return }
            let position: AVCaptureDevice.Position = current.device.position == .back ? .front : .back
            guard let device = Self.camera(at: position),
                  let next = try? AVCaptureDeviceInput(device: device) else { return }
            self.session.beginConfiguration()
            self.session.removeInput(current)
            if self.session.canAddInput(next) {
                self.session.addInput(next)
                self.input = next
            } else {
                self.session.addInput(current)
            }
            self.session.commitConfiguration()
            let hasFlash = self.input?.device.hasFlash ?? false
            self.publish {
                $0.flashAvailable = hasFlash
                if !hasFlash { $0.flashMode = .off }
            }
        }
    }

    func capture(_ completion: @escaping (Data?) -> Void) {
        guard !capturing, availability == .running else { return }
        capturing = true
        let mode = flashMode
        queue.async { [weak self] in
            guard let self else { return }
            let settings = AVCapturePhotoSettings()
            if self.output.supportedFlashModes.contains(mode) { settings.flashMode = mode }
            self.completion = completion
            self.output.capturePhoto(with: settings, delegate: self)
        }
    }

    private func run() {
        queue.async { [weak self] in
            guard let self else { return }
            if !self.configured {
                guard self.configure() else {
                    self.publish { $0.availability = .unavailable }
                    return
                }
            }
            if !self.session.isRunning { self.session.startRunning() }
            let hasFlash = self.input?.device.hasFlash ?? false
            let canFlip = Self.camera(at: .front) != nil && Self.camera(at: .back) != nil
            self.publish {
                $0.availability = .running
                $0.flashAvailable = hasFlash
                $0.canFlip = canFlip
            }
        }
    }

    private func configure() -> Bool {
        guard let device = Self.camera(at: .back) ?? AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device) else { return false }
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        session.sessionPreset = .photo
        guard session.canAddInput(input), session.canAddOutput(output) else { return false }
        session.addInput(input)
        session.addOutput(output)
        output.maxPhotoQualityPrioritization = .balanced
        self.input = input
        configured = true
        return true
    }

    private static func camera(at position: AVCaptureDevice.Position) -> AVCaptureDevice? {
        AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: position)
    }

    private func publish(_ change: @escaping (CameraController) -> Void) {
        DispatchQueue.main.async { change(self) }
    }
}

extension CameraController: AVCapturePhotoCaptureDelegate {
    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        let data = error == nil ? photo.fileDataRepresentation() : nil
        let completion = self.completion
        self.completion = nil
        publish {
            $0.capturing = false
            completion?(data)
        }
    }
}

private struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    final class PreviewView: UIView {
        override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
        var previewLayer: AVCaptureVideoPreviewLayer {
            // The layer class is fixed above.
            layer as! AVCaptureVideoPreviewLayer // swiftlint:disable:this force_cast
        }
    }

    func makeUIView(context: Context) -> PreviewView {
        let view = PreviewView()
        view.backgroundColor = .black
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ uiView: PreviewView, context: Context) {}
}

/// Full-screen capture: live preview, shutter, flip, flash, and a library picker. Returns a metadata-free JPEG.
struct PhotoCaptureView: View {
    let onUse: (PreparedPhoto) -> Void
    let onCancel: () -> Void

    @StateObject private var camera = CameraController()
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var pickerItem: PhotosPickerItem?
    @State private var captured: PreparedPhoto?
    @State private var preparing = false
    @State private var failure: LocalizedStringKey?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let captured {
                reviewLayer(captured)
            } else {
                captureLayer
            }
        }
        .preferredColorScheme(.dark)
        .statusBarHidden()
        .onAppear { camera.start() }
        .onDisappear { camera.stop() }
        .onChange(of: scenePhase) { _, phase in
            guard captured == nil else { return }
            if phase == .active { camera.start() } else if phase == .background { camera.stop() }
        }
        .onChange(of: pickerItem) { _, item in
            guard let item else { return }
            pickerItem = nil
            Task { await prepareLibraryItem(item) }
        }
    }

    // MARK: Capture

    private var captureLayer: some View {
        VStack(spacing: 0) {
            topBar
            ZStack {
                switch camera.availability {
                case .running, .starting:
                    CameraPreview(session: camera.session)
                        .accessibilityLabel("Camera preview")
                        .overlay {
                            if camera.availability == .starting { ProgressView().tint(.white) }
                        }
                case .unavailable:
                    cameraMessage(icon: "camera.metering.unknown", title: "Camera unavailable",
                                  text: "This device has no camera available. Choose a photo from your library instead.",
                                  settings: false)
                case .denied:
                    cameraMessage(icon: "video.slash", title: "Camera access is off",
                                  text: "Allow camera access in Settings to take a photo, or choose one from your library.",
                                  settings: true)
                }
                if preparing {
                    Color.black.opacity(0.45)
                    ProgressView("Preparing photo…").tint(.white).foregroundStyle(.white)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: 22))
            .padding(.horizontal, 6)

            if let failure {
                Text(failure)
                    .font(.footnote)
                    .foregroundStyle(.white)
                    .padding(.top, 10)
                    .padding(.horizontal, 20)
            }
            bottomBar
        }
    }

    private var topBar: some View {
        HStack {
            circleButton("Close camera", icon: "xmark", action: onCancel)
            Spacer()
            if camera.flashAvailable && camera.availability == .running {
                circleButton(camera.flashMode == .on ? "Flash on" : "Flash off",
                             icon: camera.flashMode == .on ? "bolt.fill" : "bolt.slash.fill",
                             highlighted: camera.flashMode == .on) { camera.toggleFlash() }
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
    }

    private var bottomBar: some View {
        HStack {
            PhotosPicker(selection: $pickerItem, matching: .images, preferredItemEncoding: .compatible) {
                Image(systemName: "photo.on.rectangle")
                    .font(.system(size: 20, weight: .semibold))
                    .foregroundStyle(.white)
                    .frame(width: 52, height: 52)
                    .background(Color.white.opacity(0.16), in: RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Color.white.opacity(0.5), lineWidth: 1.5))
            }
            .accessibilityLabel("Choose from library")
            .disabled(preparing)

            Spacer()

            Button {
                camera.capture { data in
                    guard let data else {
                        failure = "The photo could not be taken. Try again."
                        return
                    }
                    Task { await prepare(data) }
                }
            } label: {
                ZStack {
                    Circle().strokeBorder(Color.white, lineWidth: 5).frame(width: 80, height: 80)
                    Circle().fill(Color.white).frame(width: 64, height: 64)
                        .scaleEffect(camera.capturing && !reduceMotion ? 0.88 : 1)
                }
                .animation(reduceMotion ? nil : .easeOut(duration: 0.12), value: camera.capturing)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Take photo")
            .disabled(camera.availability != .running || camera.capturing || preparing)
            .opacity(camera.availability == .running ? 1 : 0.35)

            Spacer()

            circleButton("Switch camera", icon: "arrow.triangle.2.circlepath", size: 52) { camera.flip() }
                .disabled(!camera.canFlip || camera.availability != .running)
                .opacity(camera.canFlip && camera.availability == .running ? 1 : 0)
        }
        .padding(.horizontal, 28)
        .padding(.top, 18)
        .padding(.bottom, 14)
    }

    private func cameraMessage(icon: String, title: LocalizedStringKey, text: LocalizedStringKey, settings: Bool) -> some View {
        VStack(spacing: 14) {
            Image(systemName: icon)
                .font(.system(size: 34, weight: .medium))
                .foregroundStyle(MapPalette.lime)
                .accessibilityHidden(true)
            Text(title)
                .font(.title3.bold())
                .foregroundStyle(.white)
                .accessibilityAddTraits(.isHeader)
            Text(text)
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.78))
                .multilineTextAlignment(.center)
            if settings, let url = URL(string: UIApplication.openSettingsURLString) {
                Button("Open Settings") { openURL(url) }
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(MapPalette.ink)
                    .padding(.horizontal, 18)
                    .frame(minHeight: 44)
                    .background(MapPalette.lime, in: Capsule())
                    .buttonStyle(.plain)
            }
            PhotosPicker(selection: $pickerItem, matching: .images, preferredItemEncoding: .compatible) {
                Label("Choose from library", systemImage: "photo.on.rectangle")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 18)
                    .frame(minHeight: 44)
                    .overlay(Capsule().strokeBorder(Color.white.opacity(0.6)))
            }
            .disabled(preparing)
        }
        .padding(28)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(white: 0.1))
    }

    private func circleButton(_ label: LocalizedStringKey, icon: String, size: CGFloat = 44, highlighted: Bool = false,
                              action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(highlighted ? MapPalette.ink : .white)
                .frame(width: size, height: size)
                .background(highlighted ? MapPalette.lime : Color.white.opacity(0.16), in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    // MARK: Review

    private func reviewLayer(_ photo: PreparedPhoto) -> some View {
        VStack(spacing: 0) {
            Image(uiImage: photo.preview)
                .resizable()
                .scaledToFit()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .accessibilityLabel("Photo preview")
            HStack(spacing: 14) {
                Button {
                    captured = nil
                    camera.start()
                } label: {
                    Text("Retake")
                        .font(.headline)
                        .foregroundStyle(.white)
                        .frame(maxWidth: .infinity, minHeight: 54)
                        .background(Color.white.opacity(0.16), in: Capsule())
                }
                Button { onUse(photo) } label: {
                    Text("Use photo")
                        .font(.headline)
                        .foregroundStyle(MapPalette.ink)
                        .frame(maxWidth: .infinity, minHeight: 54)
                        .background(MapPalette.lime, in: Capsule())
                }
            }
            .buttonStyle(.plain)
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
        }
    }

    // MARK: Preparation

    private func prepareLibraryItem(_ item: PhotosPickerItem) async {
        preparing = true
        failure = nil
        do {
            guard let data = try await item.loadTransferable(type: Data.self) else {
                throw PhotoPreparationError.unreadable
            }
            await prepare(data)
        } catch {
            preparing = false
            failure = "This photo could not be read. Choose another photo."
        }
    }

    private func prepare(_ data: Data) async {
        preparing = true
        failure = nil
        defer { preparing = false }
        do {
            let photo = try await PhotoEncoder.prepare(data)
            camera.stop()
            captured = photo
        } catch {
            failure = "This photo could not be read. Choose another photo."
        }
    }
}
