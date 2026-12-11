"use client";

import { ChevronRight, CircleCheck, CircleX, Clock, ListChecks, MapPinPlus } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Feedback } from "@/components/community/Feedback";
import { Panel, Progress, toneClass, uiStyles } from "@/components/ui/controls";
import { Group, GroupRow } from "@/components/ui/Group";
import { api, errorMessage, isAbort } from "@/lib/client";
import { validId } from "@/lib/contact";
import { cx } from "@/lib/cx";
import { connectorLabel } from "@/lib/stations";
import { dateLabel, statusLabel, statusTone, type Proposal } from "@/lib/proposals";
import styles from "@/components/community/community.module.css";

function StatusChip({ status }: { status: string }) {
  const Icon = status === "approved" ? CircleCheck : status === "rejected" ? CircleX : Clock;
  return (
    <span className={cx(styles.statusChip, toneClass(statusTone(status)))}>
      <Icon size={15} strokeWidth={2.4} aria-hidden />
      {statusLabel(status)}
    </span>
  );
}

/** Port of ProposalsView: "Propose a station" and the caller's proposals with review status chips. */
export function Proposals() {
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<Proposal[]>("station-proposals", { signal: controller.signal })
      .then((list) => {
        setProposals(Array.isArray(list) ? list : []);
        setFailure(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setFailure(errorMessage(reason));
      });
    return () => controller.abort();
  }, [attempt]);

  return (
    <div className={styles.column}>
      <Link href="/proposals/new" className={uiStyles.primary}>
        <MapPinPlus size={19} strokeWidth={2.2} aria-hidden />
        Propose a station
      </Link>
      {failure ? (
        <Panel>
          <Feedback text={failure} error />
          <button type="button" className={styles.secondary} onClick={() => { setFailure(null); setAttempt((value) => value + 1); }}>Retry</button>
        </Panel>
      ) : proposals ? (
        proposals.length === 0 ? (
          <Panel>
            <span className={styles.headline} style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--muted)" }}>
              <ListChecks size={20} aria-hidden />
              No station proposals yet.
            </span>
          </Panel>
        ) : (
          <ul style={{ display: "flex", flexDirection: "column", gap: 12, listStyle: "none", margin: 0, padding: 0 }}>
            {proposals.map((proposal) => (
              <li key={proposal.id}>
                <Link href={"/proposals/" + proposal.id} className={cx(uiStyles.panel, styles.proposal)} style={{ flexDirection: "row" }}>
                  <span className={styles.proposalText}>
                    <span className={styles.headline} style={{ overflowWrap: "anywhere" }}>{proposal.station?.name}</span>
                    <StatusChip status={proposal.status} />
                    <span className={styles.caption}>Submitted {dateLabel(proposal.createdAt)}</span>
                  </span>
                  <ChevronRight size={16} strokeWidth={2.6} style={{ color: "var(--muted)", flex: "none" }} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : (
        <Panel><Progress label="Loading proposals…" /></Panel>
      )}
    </div>
  );
}

function Labeled({ label, value }: { label: string; value: string }) {
  return (
    <GroupRow>
      <span className={styles.labeled}><span>{label}</span><span className={styles.labeledValue}>{value}</span></span>
    </GroupRow>
  );
}

/** Proposal details from ProposalsView, loaded by ID so the page has its own URL. */
export function ProposalDetail() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id.toLowerCase() : "";
  const valid = validId(id);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [failure, setFailure] = useState<string | null>(valid ? null : "This proposal is no longer available.");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    api<Proposal>("station-proposals/" + id, { signal: controller.signal })
      .then((result) => {
        if (!result?.station) throw new Error("invalid");
        setProposal(result);
        setFailure(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setFailure(reason instanceof Error && reason.message === "invalid" ? "The proposal could not be read. Try again." : errorMessage(reason));
      });
    return () => controller.abort();
  }, [id, valid, attempt]);

  if (!proposal) {
    return (
      <div className={styles.form}>
        {failure ? (
          <Group>
            <GroupRow><Feedback text={failure} error /></GroupRow>
            {valid && <GroupRow><button type="button" className={styles.rowButton} onClick={() => { setFailure(null); setAttempt((value) => value + 1); }}>Retry</button></GroupRow>}
          </Group>
        ) : (
          <Progress label="Loading proposal…" />
        )}
      </div>
    );
  }

  const { station } = proposal;
  return (
    <div className={styles.form}>
      <Group header={station.name}>
        <GroupRow><span style={{ overflowWrap: "anywhere" }}>{station.address}</span></GroupRow>
        <GroupRow>
          <span className={styles.labeled} style={{ alignItems: "center" }}><span>Review status</span><StatusChip status={proposal.status} /></span>
        </GroupRow>
        <Labeled label="Submitted" value={dateLabel(proposal.createdAt)} />
        {proposal.reviewedAt && <Labeled label="Reviewed" value={dateLabel(proposal.reviewedAt)} />}
        <Labeled label="Coordinates" value={`${station.latitude}, ${station.longitude}`} />
        {proposal.status === "approved" && proposal.stationId && (
          <GroupRow>
            <Link href={"/?station=" + proposal.stationId} className={styles.rowButton} style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              View published station
              <ChevronRight size={18} aria-hidden />
            </Link>
          </GroupRow>
        )}
      </Group>
      <Group header="Chargers">
        {station.chargers.map((charger, index) => (
          <GroupRow key={index}>
            <div className={styles.rowStack}>
              <span className={styles.headline}>{charger.label}</span>
              <span className={styles.muted}>{charger.connectorTypes.map(connectorLabel).join(", ")}</span>
              {charger.latitude !== null && charger.longitude !== null && (
                <span className={styles.caption}>{charger.latitude}, {charger.longitude}</span>
              )}
            </div>
          </GroupRow>
        ))}
      </Group>
    </div>
  );
}
