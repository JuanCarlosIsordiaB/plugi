"use client";

import { Car, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { Feedback } from "@/components/community/Feedback";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Panel, PrimaryButton, Progress } from "@/components/ui/controls";
import { Group, GroupRow } from "@/components/ui/Group";
import { api, errorMessage, isAbort } from "@/lib/client";
import { IDENTIFIER_LABEL, normalizeIdentifier, VEHICLE_PRIVACY_NOTICE, type ContactVehicle, type PrivateVehicle } from "@/lib/contact";
import { cx } from "@/lib/cx";
import styles from "@/components/community/community.module.css";

/** Port of VehiclesView: the private EV profile plus vehicles registered for driver contact. */
export function Vehicles() {
  return (
    <div className={styles.form}>
      <Panel>
        <h2 className={styles.panelTitle}><Car size={24} strokeWidth={2.2} aria-hidden />Your garage</h2>
        <p className={styles.muted}>Save your EV privately or register a vehicle for charging messages.</p>
      </Panel>
      <PrivateVehicleSection />
      <ContactVehicles />
    </div>
  );
}

/** Port of PrivateVehicleSection. */
function PrivateVehicleSection() {
  const [profile, setProfile] = useState<{ vehicle: PrivateVehicle | null } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<{ vehicle: PrivateVehicle | null }>("account/vehicle", { signal: controller.signal })
      .then((reply) => {
        setProfile({ vehicle: reply?.vehicle ?? null });
        setLoadError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setLoadError(errorMessage(reason));
      });
    return () => controller.abort();
  }, [attempt]);

  async function remove() {
    setConfirm(false);
    setPending(true);
    setError(null);
    try {
      await api("account/vehicle", { method: "DELETE" });
      setProfile({ vehicle: null });
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }

  const vehicle = profile?.vehicle;
  return (
    <Group header="Private EV profile" footer={VEHICLE_PRIVACY_NOTICE}>
      {profile ? (
        <>
          {vehicle && (
            <>
              <GroupRow>
                <span className={styles.rowTitle} style={{ color: "var(--ink)" }}><Car size={19} aria-hidden />{vehicle.make} {vehicle.model}</span>
              </GroupRow>
              {vehicle.plate && <GroupRow><span className={styles.labeled}><span>Mexican plate</span><span className={styles.labeledValue}>{vehicle.plate}</span></span></GroupRow>}
              {vehicle.vin && <GroupRow><span className={styles.labeled}><span>VIN</span><span className={styles.labeledValue}>{vehicle.vin}</span></span></GroupRow>}
            </>
          )}
          <GroupRow>
            <Link href="/vehicles/edit" className={styles.rowButton} style={{ display: "flex", alignItems: "center" }} aria-disabled={pending || undefined}>
              {vehicle ? "Edit private EV" : "Add a private EV"}
            </Link>
          </GroupRow>
          {vehicle && (
            <GroupRow>
              <button type="button" className={cx(styles.rowButton, styles.rowDestructive)} onClick={() => setConfirm(true)} disabled={pending}>
                {pending ? "Removing…" : "Remove private EV"}
              </button>
            </GroupRow>
          )}
          {error && <GroupRow><Feedback text={error} error /></GroupRow>}
        </>
      ) : loadError ? (
        <>
          <GroupRow><Feedback text={loadError} error /></GroupRow>
          <GroupRow><button type="button" className={styles.rowButton} onClick={() => setAttempt((value) => value + 1)}>Retry private EV</button></GroupRow>
        </>
      ) : (
        <GroupRow><Progress label="Loading private EV…" /></GroupRow>
      )}
      <ConfirmDialog
        open={confirm}
        title="Remove the EV from your private profile?"
        message="Your saved make, model and identifier will be deleted. Driver contact registrations are not affected."
        confirmLabel="Remove private EV"
        onConfirm={() => void remove()}
        onCancel={() => setConfirm(false)}
      />
    </Group>
  );
}

/** "Vehicles registered for driver contact" and "Register for driver contact" from VehiclesView. */
function ContactVehicles() {
  const id = useId();
  const [vehicles, setVehicles] = useState<ContactVehicle[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reading, setReading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [plate, setPlate] = useState("");
  const [vin, setVin] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removal, setRemoval] = useState<ContactVehicle | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<{ vehicles: ContactVehicle[] }>("vehicles", { signal: controller.signal })
      .then((reply) => {
        setVehicles(Array.isArray(reply?.vehicles) ? reply.vehicles : []);
        setLoadError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setLoadError(errorMessage(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setReading(false);
      });
    return () => controller.abort();
  }, [attempt]);

  const plateValue = normalizeIdentifier("plate", plate);
  const vinValue = normalizeIdentifier("vin", vin);
  const busy = saving || reading;

  function retry() {
    setReading(true);
    setLoadError(null);
    setAttempt((value) => value + 1);
  }

  async function register() {
    if (busy || !plateValue || !vinValue) return;
    setSaving(true);
    setActionError(null);
    setNotice(null);
    try {
      const vehicle = await api<ContactVehicle>("vehicles", { method: "POST", body: { plate: plateValue, vin: vinValue } });
      setVehicles((current) => (current && vehicle?.id ? [...current, vehicle] : current));
      setPlate("");
      setVin("");
      setNotice("Vehicle added.");
      if (!vehicles) retry();
    } catch (reason) {
      setActionError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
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
      setActionError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Group header="Vehicles registered for driver contact">
        {vehicles && vehicles.length === 0 && (
          <GroupRow><span className={styles.muted} style={{ display: "flex", gap: 8, alignItems: "center" }}><Car size={18} aria-hidden />You haven’t registered a vehicle yet.</span></GroupRow>
        )}
        {vehicles?.map((vehicle) => (
          <GroupRow key={vehicle.id}>
            <div className={styles.rowStack}>
              <span className={styles.rowTitle}><Car size={18} aria-hidden />{vehicle.plate ?? (vehicle.vin ? "VIN ending in " + vehicle.vin.slice(-4) : "Vehicle")}</span>
              <span>{[vehicle.plateRegion, vehicle.plateCountry].filter(Boolean).join(", ")}</span>
              {vehicle.plate && vehicle.vin && <span className={styles.muted}>VIN ending in {vehicle.vin.slice(-4)}</span>}
              <button type="button" className={styles.inlineDestructive} onClick={() => setRemoval(vehicle)} disabled={busy} aria-label={vehicle.plate ? `Remove vehicle ${vehicle.plate}` : "Remove vehicle"}>
                Remove vehicle
              </button>
            </div>
          </GroupRow>
        ))}
        {!vehicles && !loadError && <GroupRow><Progress label="Loading vehicles…" /></GroupRow>}
        {loadError && (
          <>
            <GroupRow><Feedback text={loadError} error /></GroupRow>
            <GroupRow><button type="button" className={styles.rowButton} onClick={retry} disabled={reading}>Retry</button></GroupRow>
          </>
        )}
      </Group>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          void register();
        }}
      >
        <Group
          header="Register for driver contact"
          footer="Register a vehicle you own with a Mexican-issued plate. Ownership is self-declared. Other drivers can contact you about charging using its plate or VIN."
        >
          <GroupRow>
            <input
              id={id + "-plate"}
              className={cx(styles.rowInput, styles.identifierInput)}
              value={plate}
              onChange={(event) => setPlate(event.target.value)}
              placeholder={IDENTIFIER_LABEL.plate}
              aria-label={IDENTIFIER_LABEL.plate}
              aria-invalid={plate.trim() !== "" && !plateValue}
              autoCapitalize="characters"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              maxLength={48}
              disabled={busy}
            />
          </GroupRow>
          <GroupRow>
            <input
              id={id + "-vin"}
              className={cx(styles.rowInput, styles.identifierInput)}
              value={vin}
              onChange={(event) => setVin(event.target.value)}
              placeholder={IDENTIFIER_LABEL.vin}
              aria-label={IDENTIFIER_LABEL.vin}
              aria-invalid={vin.trim() !== "" && !vinValue}
              autoCapitalize="characters"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              maxLength={48}
              disabled={busy}
            />
          </GroupRow>
          <GroupRow>
            <PrimaryButton type="submit" disabled={!plateValue || !vinValue || reading} pending={saving} pendingLabel="Saving…">
              <Plus size={18} strokeWidth={2.6} aria-hidden />
              Add vehicle
            </PrimaryButton>
          </GroupRow>
        </Group>
      </form>
      {actionError && <Feedback text={actionError} error />}
      {notice && <Feedback text={notice} />}

      <ConfirmDialog
        open={removal !== null}
        title="Remove this vehicle?"
        message="Drivers will lose the option to contact you through this registration."
        confirmLabel="Remove vehicle"
        onConfirm={() => {
          if (removal) void remove(removal);
        }}
        onCancel={() => setRemoval(null)}
      />
    </>
  );
}
