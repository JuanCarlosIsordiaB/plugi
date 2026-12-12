"use client";

import { useEffect, useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { PrimaryButton } from "@/components/ui/controls";
import { usePhotoUpload } from "@/hooks/usePhotoUpload";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import type { PhotoSubject } from "@/lib/photos";
import { CameraSheet } from "./CameraSheet";
import { PhotoTermsSheet } from "./PhotoTermsSheet";
import { UploadStatus } from "./UploadStatus";
import styles from "./photos.module.css";

interface AddPhotoFlowProps {
  stationId: string;
  subject: PhotoSubject;
  onClose: () => void;
  onSignIn: () => void;
  /** Called after a photo was stored, so the station can refresh its photo counts. */
  onAdded: () => void;
}

/** "Add photo" for a charger or the station: camera first, then upload progress and the moderation result. Mount it per subject. */
export function AddPhotoFlow({ stationId, subject, onClose, onSignIn, onAdded }: AddPhotoFlowProps) {
  const { t } = useLanguage();
  const [camera, setCamera] = useState(true);
  const upload = usePhotoUpload(stationId, subject.chargerId);
  const { state } = upload;
  const finished = !camera && state.phase === "idle";
  const unauthorized = state.phase === "error" && state.unauthorized;
  const stored = state.phase === "done" && state.photo.status !== "blocked";

  useEffect(() => {
    if (finished) onClose();
  }, [finished, onClose]);

  useEffect(() => {
    if (unauthorized) onSignIn();
  }, [unauthorized, onSignIn]);

  useEffect(() => {
    if (stored) onAdded();
  }, [stored, onAdded]);

  const uploading = state.phase === "uploading" || state.phase === "removing";

  return (
    <>
      <CameraSheet
        open={camera}
        onClose={() => setCamera(false)}
        onUse={(jpeg) => {
          setCamera(false);
          upload.start(jpeg);
        }}
      />
      <Sheet open={!camera && state.phase !== "idle"} title={t("Add photo")} onClose={onClose} locked={uploading}>
        <div className={styles.addFlow}>
          <p className={styles.addFlowCharger}>{subject.label}</p>
          <UploadStatus state={state} preview={upload.preview} onRetry={upload.retry} />
          {state.phase === "done" && state.photo.status === "blocked" ? (
            <PrimaryButton onClick={() => {
              upload.discard();
              setCamera(true);
            }}>{t("Take another photo")}</PrimaryButton>
          ) : (
            <PrimaryButton onClick={onClose} disabled={uploading}>{uploading ? t("Uploading…") : t("Done")}</PrimaryButton>
          )}
        </div>
      </Sheet>
      <PhotoTermsSheet
        open={state.phase === "terms"}
        accepting={state.phase === "terms" && state.accepting}
        error={state.phase === "terms" ? state.error : null}
        onAgree={() => void upload.acceptTerms()}
        onCancel={upload.declineTerms}
      />
    </>
  );
}
