"use client";

import { ArrowLeft, Check, ChevronRight, Pencil } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Feedback } from "@/components/community/Feedback";
import { CapsuleButton, PrimaryButton, Progress } from "@/components/ui/controls";
import { Group, GroupRow } from "@/components/ui/Group";
import { Sheet } from "@/components/ui/Sheet";
import { api, errorMessage, isAbort, safeReturnPath } from "@/lib/client";
import {
  IDENTIFIER_HINT,
  IDENTIFIER_LABEL,
  normalizeIdentifier,
  VEHICLE_PRIVACY_NOTICE,
  type IdentifierKind,
  type PrivateVehicle,
  type VehicleCatalog,
} from "@/lib/contact";
import { cx } from "@/lib/cx";
import styles from "@/components/community/community.module.css";

const NAME_LIMIT = 80;

/**
 * Route entry for the private EV editor. With ?setup=1 it is the optional onboarding step shown after a new
 * account signs in (AccountAccess.offersVehicleSetup); ?next= is where it continues afterwards.
 */
export function VehicleEditorScreen() {
  const params = useSearchParams();
  const onboarding = params.get("setup") === "1";
  const next = safeReturnPath(params.get("next"), onboarding ? "/" : "/vehicles");
  const [initial, setInitial] = useState<PrivateVehicle | null | undefined>(onboarding ? null : undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (onboarding) return;
    const controller = new AbortController();
    api<{ vehicle: PrivateVehicle | null }>("account/vehicle", { signal: controller.signal })
      .then((reply) => {
        setInitial(reply?.vehicle ?? null);
        setLoadError(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setLoadError(errorMessage(reason));
      });
    return () => controller.abort();
  }, [onboarding, attempt]);

  if (initial === undefined) {
    return (
      <div className={styles.form}>
        {loadError ? (
          <div className={styles.actions}>
            <Feedback text={loadError} error />
            <button type="button" className={styles.secondary} onClick={() => setAttempt((value) => value + 1)}>Retry private EV</button>
          </div>
        ) : (
          <Progress label="Loading private EV…" />
        )}
      </div>
    );
  }
  return <VehicleEditor initial={initial} onboarding={onboarding} next={next} />;
}

function inCatalog(catalog: VehicleCatalog, make: string, model: string) {
  return catalog.makes.some((entry) => entry.name === make && entry.models.includes(model));
}

/** Port of PrivateVehicleEditor: make and model, then an optional Mexican plate or VIN. */
function VehicleEditor({ initial, onboarding, next }: { initial: PrivateVehicle | null; onboarding: boolean; next: string }) {
  const router = useRouter();
  const id = useId();
  const [make, setMake] = useState(initial?.make ?? "");
  const [model, setModel] = useState(initial?.model ?? "");
  const [kind, setKind] = useState<IdentifierKind>(initial?.vin ? "vin" : "plate");
  const [identifier, setIdentifier] = useState(initial?.vin ?? initial?.plate ?? "");
  const [step, setStep] = useState<"vehicle" | "identifier">("vehicle");
  const [manual, setManual] = useState(false);
  const [catalog, setCatalog] = useState<VehicleCatalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  const [picking, setPicking] = useState<"make" | "model" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<VehicleCatalog>("vehicle-catalog", { signal: controller.signal })
      .then((result) => {
        if (!Array.isArray(result?.makes)) throw new Error("invalid");
        setCatalog(result);
        setCatalogError(null);
        // A saved vehicle outside the catalog opens in manual entry, as on iOS.
        if (initial?.make && !inCatalog(result, initial.make, initial.model)) setManual(true);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setCatalogError("The catalog is unavailable. Retry or enter your EV manually.");
      });
    return () => controller.abort();
  }, [catalogAttempt, initial]);

  const trimmedMake = make.trim();
  const trimmedModel = model.trim();
  const tooLong = trimmedMake.length > NAME_LIMIT || trimmedModel.length > NAME_LIMIT;
  const validVehicle = trimmedMake.length > 0 && trimmedModel.length > 0 && !tooLong;
  const normalized = normalizeIdentifier(kind, identifier);
  const models = catalog?.makes.find((entry) => entry.name === make)?.models ?? [];

  function finish() {
    router.replace(next);
  }

  async function save(includeIdentifier: boolean) {
    if (!validVehicle || pending) return;
    const body: Record<string, string> = { make: trimmedMake, model: trimmedModel };
    if (includeIdentifier) {
      if (!normalized) return;
      body[kind] = normalized;
    }
    setPending(true);
    setError(null);
    try {
      const reply = await api<{ vehicle: PrivateVehicle | null }>("account/vehicle", { method: "PUT", body });
      if (!reply?.vehicle) throw new Error("unexpected");
      finish();
    } catch (reason) {
      setError(reason instanceof Error && reason.message === "unexpected" ? "The vehicle could not be confirmed. Try again." : errorMessage(reason));
      setPending(false);
    }
  }

  return (
    <div className={styles.form} aria-busy={pending}>
      <h2 className="visually-hidden" aria-live="polite">{step === "vehicle" ? "Choose your EV" : "Vehicle identifier"}</h2>
      {step === "vehicle" ? (
        <>
          <Group header="Make and model" footer={VEHICLE_PRIVACY_NOTICE}>
            {manual ? (
              <>
                <GroupRow className={styles.fieldRow}>
                  <label className={styles.fieldRowLabel} htmlFor={id + "-make"}>Make</label>
                  <input id={id + "-make"} className={styles.rowInput} value={make} onChange={(event) => setMake(event.target.value)} placeholder="e.g. Nissan" disabled={pending} autoComplete="off" />
                </GroupRow>
                <GroupRow className={styles.fieldRow}>
                  <label className={styles.fieldRowLabel} htmlFor={id + "-model"}>Model</label>
                  <input id={id + "-model"} className={styles.rowInput} value={model} onChange={(event) => setModel(event.target.value)} placeholder="e.g. Leaf" disabled={pending} autoComplete="off" />
                </GroupRow>
                {tooLong && <GroupRow><Feedback text="Use up to 80 characters for each name." error /></GroupRow>}
                <GroupRow>
                  <button type="button" className={styles.rowButton} onClick={() => setManual(false)} disabled={pending}>Choose from the catalog</button>
                </GroupRow>
              </>
            ) : (
              <>
                {catalog ? (
                  <>
                    <PickerRow label="Make" value={make} onClick={() => setPicking("make")} disabled={pending} />
                    <PickerRow label="Model" value={model} onClick={() => setPicking("model")} disabled={pending || models.length === 0} />
                  </>
                ) : catalogError ? (
                  <>
                    <GroupRow><Feedback text={catalogError} error /></GroupRow>
                    <GroupRow><button type="button" className={cx(styles.rowButton, styles.rowButtonStrong)} onClick={() => { setCatalogError(null); setCatalogAttempt((value) => value + 1); }}>Retry catalog</button></GroupRow>
                  </>
                ) : (
                  <GroupRow><Progress label="Loading EV catalog…" /></GroupRow>
                )}
                <GroupRow>
                  <button type="button" className={styles.rowButton} onClick={() => setManual(true)} disabled={pending}>
                    <Pencil size={17} strokeWidth={2.2} aria-hidden />
                    Enter make and model manually
                  </button>
                </GroupRow>
              </>
            )}
          </Group>
          <div className={styles.actions}>
            <PrimaryButton
              onClick={() => {
                setError(null);
                setStep("identifier");
              }}
              disabled={!validVehicle || pending}
            >
              Continue
            </PrimaryButton>
            {onboarding && (
              <>
                <CapsuleButton tone="tonal" onClick={finish} disabled={pending}>Skip vehicle setup</CapsuleButton>
                <p className={styles.footnote} style={{ textAlign: "center" }}>You can add or change your EV later in My vehicles.</p>
              </>
            )}
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save(true);
          }}
          style={{ display: "flex", flexDirection: "column", gap: 24 }}
        >
          <Group header="Optional identifier" footer={`${IDENTIFIER_HINT[kind]} ${VEHICLE_PRIVACY_NOTICE}`}>
            <GroupRow>
              <fieldset className={styles.segmented}>
                <legend className="visually-hidden">Identifier</legend>
                {(["plate", "vin"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={cx(styles.segment, kind === option && styles.segmentSelected)}
                    aria-pressed={kind === option}
                    onClick={() => {
                      if (kind === option) return;
                      setKind(option);
                      setIdentifier("");
                      setError(null);
                    }}
                    disabled={pending}
                  >
                    {option === "plate" ? "Mexican plate" : "VIN"}
                  </button>
                ))}
              </fieldset>
            </GroupRow>
            <GroupRow className={styles.fieldRow}>
              <label className={styles.fieldRowLabel} htmlFor={id + "-identifier"}>{IDENTIFIER_LABEL[kind]}</label>
              <input
                id={id + "-identifier"}
                className={cx(styles.rowInput, styles.identifierInput)}
                value={identifier}
                onChange={(event) => setIdentifier(event.target.value)}
                placeholder={kind === "plate" ? "e.g. ABC123A" : "17 characters"}
                aria-invalid={identifier.trim() !== "" && !normalized}
                autoCapitalize="characters"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                maxLength={48}
                disabled={pending}
              />
            </GroupRow>
          </Group>
          <div className={styles.actions}>
            <PrimaryButton type="submit" disabled={!normalized} pending={pending} pendingLabel="Saving…">
              Save vehicle
            </PrimaryButton>
            <CapsuleButton tone="tonal" onClick={() => void save(false)} disabled={pending}>
              {onboarding ? "Skip identifier and save EV" : "Save without an identifier"}
            </CapsuleButton>
            <button type="button" className={styles.textLink} onClick={() => { setStep("vehicle"); setError(null); }} disabled={pending}>
              <ArrowLeft size={17} strokeWidth={2.2} aria-hidden />
              Back to make and model
            </button>
          </div>
        </form>
      )}
      {error && <Feedback text={error} error />}

      {catalog && (
        <CatalogChoice
          open={picking !== null}
          title={picking === "model" ? "Choose a model" : "Choose a make"}
          values={picking === "model" ? models : catalog.makes.map((entry) => entry.name)}
          selected={picking === "model" ? model : make}
          onClose={() => setPicking(null)}
          onSelect={(value) => {
            if (picking === "make") {
              if (value !== make) {
                setMake(value);
                setModel("");
              }
            } else {
              setModel(value);
            }
            setPicking(null);
          }}
        />
      )}
    </div>
  );
}

function PickerRow({ label, value, onClick, disabled }: { label: string; value: string; onClick: () => void; disabled?: boolean }) {
  return (
    <GroupRow>
      <button type="button" className={cx(styles.rowButton, styles.labeled, styles.labeledButton)} style={{ color: "var(--ink)" }} onClick={onClick} disabled={disabled}>
        <span>{label}</span>
        <span className={styles.labeledValue} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          {value || "Choose"}
          <ChevronRight size={16} aria-hidden />
        </span>
      </button>
    </GroupRow>
  );
}

/** Port of CatalogChoice: a searchable list in a sheet. */
function CatalogChoice({ open, title, values, selected, onClose, onSelect }: {
  open: boolean;
  title: string;
  values: string[];
  selected: string;
  onClose: () => void;
  onSelect: (value: string) => void;
}) {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const matches = query ? values.filter((value) => value.toLowerCase().includes(query)) : values;
  return (
    <Sheet
      open={open}
      title={title}
      onClose={() => {
        setSearch("");
        onClose();
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 12, padding: "12px 16px calc(16px + var(--safe-bottom))" }}>
        <input
          type="search"
          className={styles.search}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search"
          aria-label={"Search " + title.replace(/^Choose an? /, "") + "s"}
          autoFocus
        />
        <div className={styles.choiceList}>
          <Group>
            {matches.map((value) => (
              <GroupRow key={value}>
                <button
                  type="button"
                  className={styles.labeled}
                  style={{ minHeight: 22, alignItems: "center", textAlign: "left" }}
                  onClick={() => {
                    setSearch("");
                    onSelect(value);
                  }}
                  aria-current={value === selected || undefined}
                >
                  <span>{value}</span>
                  {value === selected && <Check size={18} color="var(--green)" aria-hidden />}
                </button>
              </GroupRow>
            ))}
            {matches.length === 0 && <GroupRow><span className={styles.muted}>No matches</span></GroupRow>}
          </Group>
        </div>
      </div>
    </Sheet>
  );
}
