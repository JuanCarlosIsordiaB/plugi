"use client";

import { Camera, Images, SwitchCamera, X, Zap, ZapOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Spinner } from "@/components/ui/controls";
import { cx } from "@/lib/cx";
import type { CopyKey } from "@/lib/i18n/messages";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { captureFrame, reencodeImage, UnsupportedImageError } from "@/lib/photos";
import styles from "./photos.module.css";

interface CameraSheetProps {
  open: boolean;
  onClose: () => void;
  /** Receives a re-encoded, metadata-free JPEG the user confirmed with "Use photo". */
  onUse: (jpeg: Blob) => void;
}

/**
 * Full-screen in-app camera: live preview (rear camera first), shutter, flip, torch when supported, and a
 * library button. Falls back to file inputs when the camera is unavailable or access is denied. Every media
 * track stops when the sheet closes.
 */
export function CameraSheet({ open, onClose, onUse }: CameraSheetProps) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={styles.camera}
      aria-label={t("Camera")}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {open && <CameraBody onClose={onClose} onUse={onUse} />}
    </dialog>
  );
}

const UNSUPPORTED_IMAGE: CopyKey = "This image can't be opened here. Choose a JPEG or PNG photo, or take a new one.";

type Facing = "environment" | "user";
type Mode = "starting" | "live" | "denied" | "unavailable";
interface Shot {
  blob: Blob;
  url: string;
}

interface TorchCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
}

interface TorchConstraintSet extends MediaTrackConstraintSet {
  torch?: boolean;
}

/** getUserMedia exists only in secure contexts (HTTPS or localhost) and supporting browsers. */
function cameraSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
}

function CameraBody({ onClose, onUse }: { onClose: () => void; onUse: (jpeg: Blob) => void }) {
  const { t } = useLanguage();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const library = useRef<HTMLInputElement>(null);
  const capture = useRef<HTMLInputElement>(null);
  const shutter = useRef<HTMLButtonElement>(null);
  const [facing, setFacing] = useState<Facing>("environment");
  const [mode, setMode] = useState<Mode>(() => (cameraSupported() ? "starting" : "unavailable"));
  const [canFlip, setCanFlip] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CopyKey | null>(null);

  useEffect(() => {
    if (!cameraSupported()) return;
    const element = video.current;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } } })
      .then(async (media) => {
        if (cancelled) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = media;
        if (element) {
          element.srcObject = media;
          await element.play().catch(() => undefined);
        }
        const track = media.getVideoTracks()[0];
        const capabilities = (track?.getCapabilities?.() ?? {}) as TorchCapabilities;
        setTorchSupported(capabilities.torch === true);
        setTorchOn(false);
        const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
        if (cancelled) return;
        setCanFlip(devices.filter((device) => device.kind === "videoinput").length > 1);
        setMode("live");
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        const name = reason instanceof DOMException ? reason.name : "";
        setMode(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable");
      });
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      if (element) element.srcObject = null;
    };
  }, [facing]);

  useEffect(() => {
    if (mode === "live" && !shot) shutter.current?.focus();
  }, [mode, shot]);

  useEffect(() => () => {
    if (shot) URL.revokeObjectURL(shot.url);
  }, [shot]);

  async function toggleTorch() {
    const track = stream.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as TorchConstraintSet] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }

  async function takePhoto() {
    const element = video.current;
    if (!element || element.videoWidth === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await captureFrame(element);
      setShot({ blob, url: URL.createObjectURL(blob) });
    } catch (reason) {
      setError(reason instanceof UnsupportedImageError ? UNSUPPORTED_IMAGE : "The photo could not be taken. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function choose(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await reencodeImage(file);
      setShot({ blob, url: URL.createObjectURL(blob) });
    } catch (reason) {
      setError(reason instanceof UnsupportedImageError ? UNSUPPORTED_IMAGE : "The photo could not be opened. Try another photo.");
    } finally {
      setBusy(false);
    }
  }

  const fallback = mode === "denied" || mode === "unavailable";

  return (
    <div className={styles.cameraBody}>
      <input
        ref={library}
        type="file"
        accept="image/*"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <input
        ref={capture}
        type="file"
        accept="image/*"
        capture="environment"
        className="visually-hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      <div className={styles.cameraStage}>
        {!fallback && (
          <video
            ref={video}
            className={cx(styles.cameraVideo, facing === "user" && styles.mirrored)}
            playsInline
            muted
            autoPlay
            aria-label={t("Camera preview")}
            hidden={shot !== null}
          />
        )}
        {shot && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={styles.cameraShot} src={shot.url} alt={t("Photo preview")} />
        )}
        {mode === "starting" && !shot && (
          <div className={styles.cameraMessage} role="status">
            <Spinner />
            <p>{t("Allow camera access to photograph the station or charger. Plugi uses the camera only while this screen is open.")}</p>
          </div>
        )}
        {fallback && !shot && (
          <div className={styles.cameraMessage}>
            <Camera size={40} strokeWidth={1.6} aria-hidden />
            <h2 className={styles.cameraMessageTitle}>{mode === "denied" ? t("Camera access is off") : t("Camera unavailable")}</h2>
            <p>
              {mode === "denied"
                ? t("To take a photo here, allow camera access for this site in your browser settings. You can also take or choose a photo below.")
                : t("This browser can't open the camera here. Take or choose a photo instead.")}
            </p>
            <div className={styles.cameraFallbackActions}>
              <button type="button" className={styles.limeButton} onClick={() => capture.current?.click()} disabled={busy}>
                <Camera size={18} aria-hidden /> {t("Take photo")}
              </button>
              <button type="button" className={styles.ghostButton} onClick={() => library.current?.click()} disabled={busy}>
                <Images size={18} aria-hidden /> {t("Choose from library")}
              </button>
            </div>
          </div>
        )}
        {busy && <div className={styles.cameraBusy}><Spinner label={t("Preparing photo")} /></div>}
      </div>

      <div className={styles.cameraTop}>
        <button type="button" className={styles.roundIcon} onClick={onClose} aria-label={t("Close camera")}>
          <X size={22} strokeWidth={2.4} aria-hidden />
        </button>
        {torchSupported && mode === "live" && !shot && (
          <button
            type="button"
            className={cx(styles.roundIcon, torchOn && styles.roundIconOn)}
            onClick={() => void toggleTorch()}
            aria-label={torchOn ? t("Turn flash off") : t("Turn flash on")}
            aria-pressed={torchOn}
          >
            {torchOn ? <Zap size={20} aria-hidden /> : <ZapOff size={20} aria-hidden />}
          </button>
        )}
      </div>

      {error && <p className={styles.cameraError} role="alert">{t(error)}</p>}

      {shot ? (
        <div className={styles.cameraBottom}>
          <button type="button" className={styles.ghostButton} onClick={() => setShot(null)}>{t("Retake")}</button>
          <button type="button" className={styles.limeButton} onClick={() => onUse(shot.blob)} autoFocus>{t("Use photo")}</button>
        </div>
      ) : !fallback ? (
        <div className={styles.cameraControls}>
          <button type="button" className={styles.libraryButton} onClick={() => library.current?.click()} aria-label={t("Choose from library")} disabled={busy}>
            <Images size={22} aria-hidden />
          </button>
          <button
            ref={shutter}
            type="button"
            className={styles.shutter}
            onClick={() => void takePhoto()}
            disabled={mode !== "live" || busy}
            aria-label={t("Take photo")}
          />
          {canFlip ? (
            <button
              type="button"
              className={styles.roundIcon}
              onClick={() => setFacing((value) => (value === "environment" ? "user" : "environment"))}
              aria-label={facing === "environment" ? t("Switch to front camera") : t("Switch to rear camera")}
            >
              <SwitchCamera size={22} aria-hidden />
            </button>
          ) : <span className={styles.controlSpacer} />}
        </div>
      ) : null}
    </div>
  );
}
