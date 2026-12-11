"use client";

import { CircleCheck, Map as MapIcon, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { Feedback } from "@/components/community/Feedback";
import { Progress } from "@/components/ui/controls";
import { Group, GroupRow } from "@/components/ui/Group";
import { api, ApiError, errorMessage, isAbort } from "@/lib/client";
import { cx } from "@/lib/cx";
import {
  ADDRESS_LIMIT,
  formatCoordinate,
  LABEL_LIMIT,
  MAX_CHARGERS,
  MAX_CONNECTORS,
  NAME_LIMIT,
  parseCoordinate,
  type ConnectorType,
  type ProposedCharger,
  type ProposedStation,
} from "@/lib/proposals";
import { LocationPicker } from "./LocationPicker";
import styles from "@/components/community/community.module.css";

interface ChargerDraft {
  key: number;
  label: string;
  connectorTypes: string[];
  latitude: string;
  longitude: string;
}

let nextKey = 1;
function draft(index: number): ChargerDraft {
  return { key: nextKey++, label: `Charger ${index}`, connectorTypes: [], latitude: "", longitude: "" };
}

const LIMIT_MESSAGE = "You can submit up to 3 station proposals every 24 hours. Try again later.";

/** Port of NewProposalView: station details, a map point picker, and 1 to 32 chargers. */
export function NewProposal() {
  const id = useId();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [chargers, setChargers] = useState<ChargerDraft[]>(() => [draft(1)]);
  const [catalog, setCatalog] = useState<ConnectorType[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [mapOpen, setMapOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<ConnectorType[]>("connector-types", { signal: controller.signal })
      .then((list) => {
        const valid = Array.isArray(list) ? list.filter((item) => typeof item?.id === "string" && typeof item?.label === "string") : [];
        setCatalog(valid);
        setCatalogError(valid.length ? null : "No connector types available.");
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setCatalogError(errorMessage(reason));
      });
    return () => controller.abort();
  }, [catalogAttempt]);

  function update(key: number, change: Partial<ChargerDraft>) {
    setChargers((list) => list.map((item) => (item.key === key ? { ...item, ...change } : item)));
  }

  function toggle(key: number, connector: string, on: boolean) {
    setChargers((list) => list.map((item) => {
      if (item.key !== key) return item;
      const set = new Set(item.connectorTypes);
      if (on) set.add(connector);
      else set.delete(connector);
      return { ...item, connectorTypes: [...set] };
    }));
  }

  async function submit() {
    if (busy) return;
    const stationName = name.trim();
    const stationAddress = address.trim();
    const lat = parseCoordinate(latitude, 90);
    const lon = parseCoordinate(longitude, 180);
    if (!stationName || stationName.length > NAME_LIMIT || !stationAddress || stationAddress.length > ADDRESS_LIMIT || lat === null || lon === null) {
      setFeedback("Enter a station name, address, and valid coordinates.");
      return;
    }
    const entries: ProposedCharger[] = [];
    for (const charger of chargers) {
      const label = charger.label.trim();
      const noCoordinates = !charger.latitude.trim() && !charger.longitude.trim();
      const chargerLat = noCoordinates ? null : parseCoordinate(charger.latitude, 90);
      const chargerLon = noCoordinates ? null : parseCoordinate(charger.longitude, 180);
      const count = charger.connectorTypes.length;
      if (!label || label.length > LABEL_LIMIT || count < 1 || count > MAX_CONNECTORS || (!noCoordinates && (chargerLat === null || chargerLon === null))) {
        setFeedback("Enter a label and connector types for each charger. Provide both coordinates if you set a charger location.");
        return;
      }
      entries.push({ label, connectorTypes: [...charger.connectorTypes].sort(), latitude: chargerLat, longitude: chargerLon });
    }
    const station: ProposedStation = { name: stationName, address: stationAddress, latitude: lat, longitude: lon, chargers: entries };
    setBusy(true);
    setFeedback(null);
    try {
      await api("station-proposals", { method: "POST", body: station });
      setSaved(true);
    } catch (reason) {
      setFeedback(reason instanceof ApiError && reason.status === 429 ? LIMIT_MESSAGE : errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }

  if (saved) {
    return (
      <div className={styles.form}>
        <Group>
          <GroupRow><span className={styles.success} role="status"><CircleCheck size={20} aria-hidden />Proposal submitted for review</span></GroupRow>
          <GroupRow><Link href="/proposals" className={cx(styles.rowButton, styles.rowButtonStrong)} style={{ display: "flex", alignItems: "center" }}>Done</Link></GroupRow>
        </Group>
      </div>
    );
  }

  const initial: [number, number] | null = (() => {
    const lat = parseCoordinate(latitude, 90);
    const lon = parseCoordinate(longitude, 180);
    return lat !== null && lon !== null ? [lon, lat] : null;
  })();
  const names = new Map(catalog.map((item) => [item.id, item.label]));

  return (
    <form
      className={styles.form}
      aria-busy={busy}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Group header="Station">
        <GroupRow><input className={styles.rowInput} value={name} onChange={(event) => setName(event.target.value)} placeholder="Station name" aria-label="Station name" maxLength={NAME_LIMIT} disabled={busy} /></GroupRow>
        <GroupRow><input className={styles.rowInput} value={address} onChange={(event) => setAddress(event.target.value)} placeholder="Address" aria-label="Address" maxLength={ADDRESS_LIMIT} autoComplete="street-address" disabled={busy} /></GroupRow>
        <GroupRow><input className={styles.rowInput} value={latitude} onChange={(event) => setLatitude(event.target.value)} placeholder="Latitude" aria-label="Latitude" inputMode="decimal" autoComplete="off" disabled={busy} /></GroupRow>
        <GroupRow><input className={styles.rowInput} value={longitude} onChange={(event) => setLongitude(event.target.value)} placeholder="Longitude" aria-label="Longitude" inputMode="decimal" autoComplete="off" disabled={busy} /></GroupRow>
        <GroupRow>
          <button type="button" className={styles.rowButton} style={{ display: "flex", alignItems: "center", gap: 8 }} onClick={() => setMapOpen(true)} disabled={busy}>
            <MapIcon size={18} aria-hidden />
            Choose location on map
          </button>
        </GroupRow>
      </Group>

      {catalogError ? (
        <Group header="Connector types">
          <GroupRow><Feedback text={catalogError} error /></GroupRow>
          <GroupRow><button type="button" className={styles.rowButton} onClick={() => { setCatalogError(null); setCatalogAttempt((value) => value + 1); }}>Retry</button></GroupRow>
        </Group>
      ) : catalog.length === 0 ? (
        <Progress label="Loading connector types…" />
      ) : null}

      {chargers.map((charger, index) => {
        const base = `${id}-charger-${charger.key}`;
        return (
          <Group key={charger.key} header={charger.label.trim() || "Charger"}>
            <GroupRow>
              <input className={styles.rowInput} value={charger.label} onChange={(event) => update(charger.key, { label: event.target.value })} placeholder="Charger label" aria-label={`Charger ${index + 1} label`} maxLength={LABEL_LIMIT} disabled={busy} />
            </GroupRow>
            <GroupRow>
              <details style={{ width: "100%" }}>
                <summary className={styles.labeled} style={{ cursor: "pointer", minHeight: 22, color: "var(--green)" }}>
                  <span>Connector types ({charger.connectorTypes.length})</span>
                  <span className={styles.labeledValue}>{charger.connectorTypes.map((type) => names.get(type) ?? type).join(", ")}</span>
                </summary>
                <fieldset style={{ border: 0, margin: "8px 0 0", padding: 0, display: "flex", flexDirection: "column" }} disabled={busy}>
                  <legend className="visually-hidden">Connector types for charger {index + 1}</legend>
                  {catalog.map((connector) => (
                    <label key={connector.id} className={styles.checkRow} style={{ minHeight: 44 }}>
                      <span>{connector.label}</span>
                      <input
                        type="checkbox"
                        checked={charger.connectorTypes.includes(connector.id)}
                        onChange={(event) => toggle(charger.key, connector.id, event.target.checked)}
                        disabled={!charger.connectorTypes.includes(connector.id) && charger.connectorTypes.length >= MAX_CONNECTORS}
                      />
                    </label>
                  ))}
                </fieldset>
              </details>
            </GroupRow>
            <GroupRow>
              <input className={styles.rowInput} id={base + "-lat"} value={charger.latitude} onChange={(event) => update(charger.key, { latitude: event.target.value })} placeholder="Charger latitude (optional)" aria-label={`Charger ${index + 1} latitude (optional)`} inputMode="decimal" autoComplete="off" disabled={busy} />
            </GroupRow>
            <GroupRow>
              <input className={styles.rowInput} id={base + "-lon"} value={charger.longitude} onChange={(event) => update(charger.key, { longitude: event.target.value })} placeholder="Charger longitude (optional)" aria-label={`Charger ${index + 1} longitude (optional)`} inputMode="decimal" autoComplete="off" disabled={busy} />
            </GroupRow>
            {chargers.length > 1 && (
              <GroupRow>
                <button type="button" className={cx(styles.rowButton, styles.rowDestructive)} onClick={() => setChargers((list) => list.filter((item) => item.key !== charger.key))} disabled={busy}>
                  Remove charger
                </button>
              </GroupRow>
            )}
          </Group>
        );
      })}

      <Group footer={chargers.length >= MAX_CHARGERS ? `A station can have up to ${MAX_CHARGERS} chargers.` : undefined}>
        <GroupRow>
          <button
            type="button"
            className={styles.rowButton}
            style={{ display: "flex", alignItems: "center", gap: 8 }}
            onClick={() => setChargers((list) => [...list, draft(list.length + 1)])}
            disabled={busy || chargers.length >= MAX_CHARGERS}
          >
            <Plus size={18} aria-hidden />
            Add charger
          </button>
        </GroupRow>
      </Group>

      {feedback && <Feedback text={feedback} error />}

      <Group>
        <GroupRow>
          <button type="submit" className={cx(styles.rowButton, styles.rowButtonStrong)} disabled={busy || catalog.length === 0}>
            {busy ? "Submitting…" : "Submit proposal"}
          </button>
        </GroupRow>
      </Group>

      <LocationPicker
        open={mapOpen}
        initial={initial}
        onClose={() => setMapOpen(false)}
        onPick={(lon, lat) => {
          setLatitude(formatCoordinate(lat));
          setLongitude(formatCoordinate(lon));
          setMapOpen(false);
        }}
      />
    </form>
  );
}
