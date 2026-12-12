"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, errorFeedback, isAbort, type FeedbackMessage } from "@/lib/client";
import {
  acceptPhotoTerms, completeUpload, deletePhoto, PhotoTermsRequiredError, requestUpload, uploadBytes, uploadErrorMessage,
  type Photo,
} from "@/lib/photos";

/** What Retry does after a failure: start over, only re-run `complete`, or retry removing the stored photo. */
export type RetryStep = "upload" | "complete" | "remove";

export type PhotoUploadState =
  | { phase: "idle" }
  | { phase: "uploading"; fraction: number; finishing: boolean }
  | { phase: "terms"; accepting: boolean; error: FeedbackMessage | null }
  | { phase: "done"; photo: Photo }
  | { phase: "removing" }
  | { phase: "error"; message: FeedbackMessage; unauthorized: boolean; retry: RetryStep };

/** A photo the API has reserved. Once reserved, discarding it requires a DELETE. */
interface Reserved {
  photoId: string;
  /** True once the PUT finished, so Retry can skip straight to `complete`. */
  uploaded: boolean;
  /** The in-flight `complete` call, which cannot be cancelled server-side. */
  completing: Promise<unknown> | null;
}

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/**
 * Deletes a reserved photo. A DELETE can race with a `complete` still running on the server; in that case
 * it waits for `complete` to settle and tries once more. A 404 means the photo is already gone.
 */
async function removeReserved(stationId: string, chargerId: string | null, reserved: Reserved): Promise<void> {
  const completing = reserved.completing;
  try {
    await deletePhoto(stationId, chargerId, reserved.photoId);
  } catch (error) {
    if (!completing) {
      if (isNotFound(error)) return;
      throw error;
    }
    await completing.catch(() => undefined);
    try {
      await deletePhoto(stationId, chargerId, reserved.photoId);
    } catch (second) {
      if (!isNotFound(second)) throw second;
    }
  }
}

/**
 * Runs the photo upload for one JPEG at a time: reserve → PUT to storage → complete. A null `chargerId` uploads a
 * photo of the station itself. Pauses for the photo rules when the API asks (428). Discarding or unmounting after
 * the photo was reserved deletes it, so a photo the user removed while it was being checked is never left published.
 */
export function usePhotoUpload(stationId: string, chargerId: string | null) {
  const [state, setState] = useState<PhotoUploadState>({ phase: "idle" });
  const [preview, setPreview] = useState<string | null>(null);
  const pending = useRef<Blob | null>(null);
  const controller = useRef<AbortController | null>(null);
  const reserved = useRef<Reserved | null>(null);
  /** Increments whenever a run is superseded or discarded, so late results are ignored. */
  const generation = useRef(0);
  const ids = useRef({ stationId, chargerId });
  useEffect(() => {
    ids.current = { stationId, chargerId };
  }, [stationId, chargerId]);

  useEffect(() => () => {
    generation.current++;
    controller.current?.abort();
    const current = reserved.current;
    // Best effort on unmount: there is no screen left to show an error in.
    if (current) void removeReserved(ids.current.stationId, ids.current.chargerId, current).catch(() => undefined);
  }, []);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const fail = useCallback((error: unknown, retry: RetryStep) => {
    setState({ phase: "error", message: uploadErrorMessage(error), unauthorized: error instanceof ApiError && error.status === 401, retry });
  }, []);

  const finish = useCallback(async (runId: number, current: Reserved) => {
    setState({ phase: "uploading", fraction: 1, finishing: true });
    const completing = completeUpload(stationId, chargerId, current.photoId);
    current.completing = completing;
    try {
      const photo = await completing;
      if (runId !== generation.current) return;
      pending.current = null;
      reserved.current = null;
      setState({ phase: "done", photo });
    } catch (error) {
      if (runId !== generation.current) return;
      // A failed `complete` keeps the photo retryable (for example "Upload the photo before completing it").
      fail(error, "complete");
    } finally {
      if (current.completing === completing) current.completing = null;
    }
  }, [stationId, chargerId, fail]);

  const run = useCallback(async (jpeg: Blob) => {
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const runId = ++generation.current;
    setState({ phase: "uploading", fraction: 0, finishing: false });
    let current: Reserved;
    try {
      const ticket = await requestUpload(stationId, chargerId, jpeg, abort.signal);
      current = { photoId: ticket.photoId, uploaded: false, completing: null };
      if (runId !== generation.current) {
        // Discarded while the reservation was in flight.
        void removeReserved(stationId, chargerId, current).catch(() => undefined);
        return;
      }
      reserved.current = current;
      await uploadBytes(ticket, jpeg, (fraction) => {
        if (runId === generation.current) setState({ phase: "uploading", fraction, finishing: false });
      }, abort.signal);
      current.uploaded = true;
    } catch (error) {
      if (isAbort(error) || runId !== generation.current) return;
      if (error instanceof PhotoTermsRequiredError) {
        setState({ phase: "terms", accepting: false, error: null });
        return;
      }
      fail(error, "upload");
      return;
    }
    if (runId !== generation.current) return;
    await finish(runId, current);
  }, [stationId, chargerId, fail, finish]);

  /** Deletes a reserved or finished photo and returns to idle; shows a retryable error if the DELETE fails. */
  const remove = useCallback(async (target: Reserved) => {
    setState({ phase: "removing" });
    try {
      await removeReserved(stationId, chargerId, target);
    } catch (error) {
      reserved.current = target;
      setState({
        phase: "error",
        message: "The photo could not be removed. Try again.",
        unauthorized: error instanceof ApiError && error.status === 401,
        retry: "remove",
      });
      return;
    }
    reserved.current = null;
    pending.current = null;
    setPreview(null);
    setState({ phase: "idle" });
  }, [stationId, chargerId]);

  const start = useCallback((jpeg: Blob) => {
    pending.current = jpeg;
    reserved.current = null;
    setPreview(URL.createObjectURL(jpeg));
    void run(jpeg);
  }, [run]);

  const retry = useCallback(() => {
    if (state.phase !== "error") return;
    const current = reserved.current;
    if (state.retry === "remove" && current) {
      void remove(current);
    } else if (current?.uploaded) {
      // The bytes are already in storage: only `complete` runs again, for the same photo.
      void finish(++generation.current, current);
    } else if (pending.current) {
      // The PUT never finished: release the old reservation and start over.
      if (current) void removeReserved(stationId, chargerId, current).catch(() => undefined);
      reserved.current = null;
      void run(pending.current);
    }
  }, [state, remove, finish, run, stationId, chargerId]);

  const acceptTerms = useCallback(async () => {
    setState({ phase: "terms", accepting: true, error: null });
    try {
      await acceptPhotoTerms();
    } catch (error) {
      setState({ phase: "terms", accepting: false, error: errorFeedback(error) });
      return;
    }
    if (pending.current) void run(pending.current);
  }, [run]);

  /** Cancels the upload. A photo that may already exist (reserved, uploading, checking, or done) is deleted. */
  const discard = useCallback(() => {
    generation.current++;
    controller.current?.abort();
    controller.current = null;
    if (state.phase === "done") {
      void remove({ photoId: state.photo.id, uploaded: true, completing: null });
      return;
    }
    const current = reserved.current;
    if (current) {
      void remove(current);
      return;
    }
    pending.current = null;
    setPreview(null);
    setState({ phase: "idle" });
  }, [state, remove]);

  const declineTerms = useCallback(() => {
    pending.current = null;
    setPreview(null);
    setState({ phase: "idle" });
  }, []);

  return { state, preview, start, retry, acceptTerms, declineTerms, discard };
}
