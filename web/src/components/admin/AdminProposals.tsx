"use client";

import { ExternalLink, MapPinPlus } from "lucide-react";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorBox, Panel, Progress } from "@/components/ui/controls";
import { QUEUE_LIMIT } from "@/lib/admin";
import { api, ApiError, type FeedbackMessage } from "@/lib/client";
import { dateTimeLabel } from "@/lib/i18n/format";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import type { Proposal } from "@/lib/proposals";
import { chargerCount, connectorLabel } from "@/lib/stations";
import { useAdminAccess } from "./access";
import styles from "./admin.module.css";
import { LoadError, useOutcome } from "./parts";
import { useAdminResource } from "./useAdminData";

type Decision = "approve" | "reject";

/** GET /admin/station-proposals and POST /admin/station-proposals/:id/review. */
export function AdminProposals() {
  const { t, language } = useLanguage();
  const { failure } = useAdminAccess();
  const { data: proposals, error, reload, update } = useAdminResource<Proposal[]>("admin/station-proposals");
  const [confirming, setConfirming] = useState<{ proposal: Proposal; decision: Decision } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<FeedbackMessage | null>(null);
  const outcome = useOutcome();

  async function review(proposal: Proposal, decision: Decision) {
    setConfirming(null);
    setBusy(proposal.id);
    setActionError(null);
    outcome.clear();
    try {
      await api(`admin/station-proposals/${proposal.id}/review`, { method: "POST", body: { decision } });
      update((list) => list.filter((item) => item.id !== proposal.id));
      // The queue is capped, so more proposals may be waiting behind the ones just handled.
      if (proposals?.length === 1) reload();
      outcome.announce(decision === "approve" ? "Proposal approved. The station is now on the map." : "Proposal rejected.");
    } catch (reason) {
      if (reason instanceof ApiError && (reason.status === 409 || reason.status === 404)) {
        reload();
        outcome.announce("This item was already handled. The list was updated.");
      } else {
        setActionError(failure(reason));
      }
    } finally {
      setBusy(null);
    }
  }

  const approving = confirming?.decision === "approve";
  return (
    <>
      {outcome.node}
      {actionError && <ErrorBox>{actionError}</ErrorBox>}
      {error && <LoadError message={error} onRetry={reload} />}
      {proposals ? proposals.length === 0 ? (
        <Panel><EmptyState icon={<MapPinPlus size={24} strokeWidth={2.2} />} title={t("No pending proposals")} message={t("New station proposals appear here for review.")} /></Panel>
      ) : (
        <>
          {proposals.length >= QUEUE_LIMIT && <p className={styles.sectionNote}>{t("Showing the {0} oldest items.", QUEUE_LIMIT)}</p>}
          <ul className={styles.cardGrid}>
            {proposals.map((proposal) => {
              const { station } = proposal;
              const point = `${station.latitude},${station.longitude}`;
              return (
                <li key={proposal.id} className={styles.card} aria-busy={busy === proposal.id}>
                  <div className={styles.cardHead}>
                    <h2>{station.name}</h2>
                    <p>{station.address}</p>
                    <p>{t("Submitted")} {dateTimeLabel(proposal.createdAt, language)}</p>
                  </div>
                  <a className={styles.mapLink} href={"https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(point)} target="_blank" rel="noopener noreferrer" aria-label={t("Open the location of {0} in Google Maps, in a new tab", station.name)}>
                    {station.latitude}, {station.longitude}
                    <ExternalLink size={13} strokeWidth={2.4} aria-hidden />
                  </a>
                  <div className={styles.chargers}>
                    <h3>{chargerCount(station.chargers.length, language)}</h3>
                    <ul>
                      {station.chargers.map((charger, index) => (
                        <li key={index}>
                          <strong>{charger.label}</strong>
                          <span>{charger.connectorTypes.map((type) => connectorLabel(type, language)).join(", ")}</span>
                          {charger.latitude !== null && charger.longitude !== null && <span>{charger.latitude}, {charger.longitude}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className={styles.actions}>
                    <button type="button" className={styles.strong} disabled={busy !== null} aria-label={t("Approve {0}", station.name)} onClick={() => setConfirming({ proposal, decision: "approve" })}>{t("Approve")}</button>
                    <button type="button" className={styles.danger} disabled={busy !== null} aria-label={t("Reject {0}", station.name)} onClick={() => setConfirming({ proposal, decision: "reject" })}>{t("Reject")}</button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : !error && <Progress label="Loading proposals…" />}

      <ConfirmDialog
        open={confirming !== null}
        title={approving ? t("Approve this proposal?") : t("Reject this proposal?")}
        message={confirming ? t(approving ? "{0} will be published on the map with its chargers." : "{0} will not be published. This can't be undone.", confirming.proposal.station.name) : ""}
        confirmLabel={approving ? t("Approve") : t("Reject")}
        destructive={!approving}
        onConfirm={() => confirming && void review(confirming.proposal, confirming.decision)}
        onCancel={() => setConfirming(null)}
      />
    </>
  );
}
