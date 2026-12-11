"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { Car, ChevronRight, MessageCircle, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { Feedback } from "@/components/community/Feedback";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, PrimaryButton, Progress } from "@/components/ui/controls";
import { Group, GroupRow, RowIcon } from "@/components/ui/Group";
import { api, errorFeedback, isAbort, type FeedbackMessage } from "@/lib/client";
import {
  contactOptIn,
  contactVehicleTitle,
  IDENTIFIER_HINT,
  IDENTIFIER_LABEL,
  maskedIdentifier,
  normalizeIdentifier,
  VEHICLE_PRIVACY_NOTICE,
  vinEnding,
  type ContactIdentifier,
  type ContactVehicle,
  type IdentifierKind,
  type PrivateVehicle,
} from "@/lib/contact";
import { cx } from "@/lib/cx";
import styles from "@/components/community/community.module.css";

type PrivateProfile = { vehicle: PrivateVehicle | null };

/** Port of VehiclesView: the private EV profile plus vehicles registered for driver contact. */
export function Vehicles() {
  // Shared so the contact section can offer the private EV's identifier; null until the profile loads.
  const [profile, setProfile] = useState<PrivateProfile | null>(null);
  return (
    <div className={styles.form}>
      <PrivateVehicleSection profile={profile} onProfile={setProfile} />
      <ContactVehicles privateVehicle={profile ? profile.vehicle : undefined} />
    </div>
  );
}

/** Port of PrivateVehicleSection. */
function PrivateVehicleSection({ profile, onProfile }: { profile: PrivateProfile | null; onProfile: (profile: PrivateProfile) => void }) {
  const { t } = useLanguage();
  const [loadError, setLoadError] = useState<FeedbackMessage | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FeedbackMessage | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<{ vehicle: PrivateVehicle | null }>("account/vehicle", { signal: controller.signal })
      .then((reply) => {
        onProfile({ vehicle: reply?.vehicle ?? null });
        setLoadError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setLoadError(errorFeedback(reason));
      });
    return () => controller.abort();
  }, [attempt, onProfile]);

  async function remove() {
    setConfirm(false);
    setPending(true);
    setError(null);
    try {
      await api("account/vehicle", { method: "DELETE" });
      onProfile({ vehicle: null });
    } catch (reason) {
      setError(errorFeedback(reason));
    } finally {
      setPending(false);
    }
  }

  const vehicle = profile?.vehicle;
  return (
    <Group header={t("Private EV profile")} footer={t(VEHICLE_PRIVACY_NOTICE)}>
      {profile ? (
        <>
          {vehicle && (
            <GroupRow>
              <RowIcon accent><Car size={18} strokeWidth={2.2} /></RowIcon>
              <span className={styles.rowLine}>
                <span className={styles.rowTitle}>{vehicle.make} {vehicle.model}</span>
                {vehicle.plate && <span className={styles.labeled}><span className={styles.muted}>{t("Mexican plate")}</span><span className={styles.labeledValue}>{vehicle.plate}</span></span>}
                {vehicle.vin && <span className={styles.labeled}><span className={styles.muted}>VIN</span><span className={styles.labeledValue}>{vehicle.vin}</span></span>}
              </span>
            </GroupRow>
          )}
          <GroupRow>
            <Link href="/vehicles/edit" className={styles.rowButton} aria-disabled={pending || undefined}>
              {vehicle ? <Pencil size={18} strokeWidth={2.2} aria-hidden /> : <Plus size={18} strokeWidth={2.4} aria-hidden />}
              {vehicle ? t("Edit private EV") : t("Add a private EV")}
              <ChevronRight size={18} strokeWidth={2.4} style={{ marginLeft: "auto", color: "#b9bdb1" }} aria-hidden />
            </Link>
          </GroupRow>
          {vehicle && (
            <GroupRow>
              <button type="button" className={cx(styles.rowButton, styles.rowDestructive)} onClick={() => setConfirm(true)} disabled={pending}>
                <Trash2 size={18} strokeWidth={2.2} aria-hidden />
                {pending ? t("Removing…") : t("Remove private EV")}
              </button>
            </GroupRow>
          )}
          {error && <GroupRow><Feedback text={error} error /></GroupRow>}
        </>
      ) : loadError ? (
        <>
          <GroupRow><Feedback text={loadError} error /></GroupRow>
          <GroupRow><button type="button" className={styles.rowButton} onClick={() => setAttempt((value) => value + 1)}>{t("Retry private EV")}</button></GroupRow>
        </>
      ) : (
        <GroupRow><Progress label="Loading private EV…" /></GroupRow>
      )}
      <ConfirmDialog
        open={confirm}
        title={t("Remove the EV from your private profile?")}
        message={t("Your saved make, model and identifier will be deleted. Driver contact registrations are not affected.")}
        confirmLabel={t("Remove private EV")}
        onConfirm={() => void remove()}
        onCancel={() => setConfirm(false)}
      />
    </Group>
  );
}

/**
 * "Vehicles registered for driver contact" and "Register for driver contact" from VehiclesView.
 * `privateVehicle` is undefined while the private EV profile loads; nothing is registered from it without confirmation.
 */
function ContactVehicles({ privateVehicle }: { privateVehicle: PrivateVehicle | null | undefined }) {
  const { t, language } = useLanguage();
  const id = useId();
  const [vehicles, setVehicles] = useState<ContactVehicle[] | null>(null);
  const [loadError, setLoadError] = useState<FeedbackMessage | null>(null);
  const [reading, setReading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [plate, setPlate] = useState("");
  const [vin, setVin] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<FeedbackMessage | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removal, setRemoval] = useState<ContactVehicle | null>(null);
  const [offer, setOffer] = useState<ContactIdentifier | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<{ vehicles: ContactVehicle[] }>("vehicles", { signal: controller.signal })
      .then((reply) => {
        setVehicles(Array.isArray(reply?.vehicles) ? reply.vehicles : []);
        setLoadError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setLoadError(errorFeedback(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setReading(false);
      });
    return () => controller.abort();
  }, [attempt]);

  const plateValue = normalizeIdentifier("plate", plate);
  const vinValue = normalizeIdentifier("vin", vin);
  const plateInvalid = plate.trim() !== "" && !plateValue;
  const vinInvalid = vin.trim() !== "" && !vinValue;
  // Either identifier is enough, but a filled-in field must be valid.
  const formReady = (plateValue !== null || vinValue !== null) && !plateInvalid && !vinInvalid;
  const busy = saving || reading;
  const optIn = vehicles && privateVehicle !== undefined ? contactOptIn(privateVehicle, vehicles) : null;

  function retry() {
    setReading(true);
    setLoadError(null);
    setAttempt((value) => value + 1);
  }

  /** Sends only the identifiers provided. Resolves true when the registration was created. */
  async function add(body: Partial<Record<IdentifierKind, string>>): Promise<boolean> {
    if (busy) return false;
    setSaving(true);
    setActionError(null);
    setNotice(null);
    try {
      const vehicle = await api<ContactVehicle>("vehicles", { method: "POST", body });
      setVehicles((current) => (current && vehicle?.id ? [...current, vehicle] : current));
      setNotice("Vehicle added.");
      if (!vehicles) retry();
      return true;
    } catch (reason) {
      setActionError(errorFeedback(reason));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function register() {
    if (!formReady) return;
    const body: Partial<Record<IdentifierKind, string>> = {};
    if (plateValue) body.plate = plateValue;
    if (vinValue) body.vin = vinValue;
    if (await add(body)) {
      setPlate("");
      setVin("");
    }
  }

  function confirmOptIn() {
    const identifier = offer;
    setOffer(null);
    if (identifier) void add({ [identifier.kind]: identifier.value });
  }

  async function remove(vehicle: ContactVehicle) {
    setRemoval(null);
    if (busy) return;
    setSaving(true);
    setActionError(null);
    setNotice(null);
    try {
      await api("vehicles/" + vehicle.id, { method: "DELETE" });
      setVehicles((current) => current?.filter((item) => item.id !== vehicle.id) ?? null);
      setNotice("Vehicle removed.");
    } catch (reason) {
      setActionError(errorFeedback(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Group header={t("Vehicles registered for driver contact")}>
        {vehicles && vehicles.length === 0 && (
          <EmptyState
            icon={<Car size={24} strokeWidth={2.2} />}
            title={t("You haven’t registered a vehicle yet.")}
            message={t("Register a plate or VIN so drivers can message you about charging.")}
            action={
              <button type="button" className={styles.secondary} onClick={() => document.getElementById(id + "-plate")?.focus()} disabled={busy}>
                <Plus size={18} strokeWidth={2.4} aria-hidden />
                {t("Register a vehicle")}
              </button>
            }
          />
        )}
        {vehicles?.map((vehicle) => {
          const title = contactVehicleTitle(vehicle, language);
          const jurisdiction = vehicle.plate ? [vehicle.plateRegion, vehicle.plateCountry].filter(Boolean).join(", ") : "";
          return (
            <GroupRow key={vehicle.id}>
              <RowIcon><Car size={18} strokeWidth={2.2} /></RowIcon>
              <span className={styles.rowLine}>
                <span className={styles.rowTitle}>{title}</span>
                {jurisdiction && <span className={styles.muted}>{jurisdiction}</span>}
                {vehicle.plate && vehicle.vin && <span className={styles.muted}>{vinEnding(vehicle.vin, language)}</span>}
              </span>
              <button type="button" className={styles.inlineDestructive} onClick={() => setRemoval(vehicle)} disabled={busy} aria-label={t("Remove vehicle {0}", title)}>
                {t("Remove")}
              </button>
            </GroupRow>
          );
        })}
        {optIn && (
          <GroupRow className={styles.callout}>
            <div className={styles.rowStack}>
              <span className={styles.calloutText}>
                <MessageCircle size={17} strokeWidth={2.2} aria-hidden />
                {t("Your private EV profile has {0}.", maskedIdentifier(optIn, language))}
              </span>
              <button type="button" className={styles.inlineButton} onClick={() => setOffer(optIn)} disabled={busy}>
                {t("Let drivers contact me about this EV")}
              </button>
            </div>
          </GroupRow>
        )}
        {!vehicles && !loadError && <GroupRow><Progress label="Loading vehicles…" /></GroupRow>}
        {loadError && (
          <>
            <GroupRow><Feedback text={loadError} error /></GroupRow>
            <GroupRow><button type="button" className={styles.rowButton} onClick={retry} disabled={reading}>{t("Retry")}</button></GroupRow>
          </>
        )}
      </Group>

      <form
        className={styles.stack}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void register();
        }}
      >
        <Group
          header={t("Register for driver contact")}
          footer={t("A Mexican-issued plate or a VIN is enough; you can enter both. Register only a vehicle you own. Ownership is self-declared. Other drivers can contact you about charging using the identifier you register.")}
        >
          {(["plate", "vin"] as const).map((kind) => {
            const value = kind === "plate" ? plate : vin;
            const invalid = kind === "plate" ? plateInvalid : vinInvalid;
            const inputId = `${id}-${kind}`;
            return (
              <GroupRow key={kind} className={styles.fieldRow}>
                <label className={styles.fieldRowLabel} htmlFor={inputId}>{t(IDENTIFIER_LABEL[kind])}</label>
                <input
                  id={inputId}
                  className={cx(styles.rowInput, styles.identifierInput)}
                  value={value}
                  onChange={(event) => (kind === "plate" ? setPlate : setVin)(event.target.value)}
                  placeholder={kind === "plate" ? t("e.g. ABC123A") : t("17 characters")}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? inputId + "-hint" : undefined}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={48}
                  disabled={busy}
                />
                {invalid && <span id={inputId + "-hint"} className={styles.fieldRowError}>{t(IDENTIFIER_HINT[kind])}</span>}
              </GroupRow>
            );
          })}
        </Group>
        <PrimaryButton type="submit" disabled={!formReady || reading} pending={saving} pendingLabel="Saving…">
          <Plus size={18} strokeWidth={2.6} aria-hidden />
          {t("Add vehicle")}
        </PrimaryButton>
      </form>
      {actionError && <Feedback text={actionError} error />}
      {notice && <Feedback text={notice} />}

      <ConfirmDialog
        open={removal !== null}
        title={t("Remove this vehicle?")}
        message={t("Drivers will lose the option to contact you through this registration.")}
        confirmLabel={t("Remove vehicle")}
        onConfirm={() => {
          if (removal) void remove(removal);
        }}
        onCancel={() => setRemoval(null)}
      />
      <ConfirmDialog
        open={offer !== null}
        title={t("Let drivers contact you about this EV?")}
        message={
          offer
            ? t("{0} will be registered for driver contact. Other drivers who know it will be able to message you about charging. Your make and model stay private. Confirm only if you own this vehicle. You can remove it anytime under Vehicles registered for driver contact.", maskedIdentifier(offer, language))
            : ""
        }
        confirmLabel={t("Allow contact")}
        destructive={false}
        onConfirm={confirmOptIn}
        onCancel={() => setOffer(null)}
      />
    </>
  );
}
