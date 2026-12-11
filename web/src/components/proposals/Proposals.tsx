"use client";

import { dateTimeLabel } from "@/lib/i18n/format";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { ChevronRight, CircleCheck, CircleX, Clock, MapPin, MapPinPlus, PlugZap } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Feedback } from "@/components/community/Feedback";
import { EmptyState, Panel, Progress, toneClass, uiStyles } from "@/components/ui/controls";
import { Group, GroupRow, RowIcon } from "@/components/ui/Group";
import { api, errorFeedback, isAbort, type FeedbackMessage } from "@/lib/client";
import { validId } from "@/lib/contact";
import { cx } from "@/lib/cx";
import { connectorLabel } from "@/lib/stations";
import { statusLabel, statusTone, type Proposal } from "@/lib/proposals";
import styles from "@/components/community/community.module.css";

function StatusChip({ status }: { status: string }) {
  const { language } = useLanguage();
  const Icon = status === "approved" ? CircleCheck : status === "rejected" ? CircleX : Clock;
  return (
    <span className={cx(styles.statusChip, toneClass(statusTone(status)))}>
      <Icon size={15} strokeWidth={2.4} aria-hidden />
      {statusLabel(status, language)}
    </span>
  );
}

/** Port of ProposalsView: "Propose a station" and the caller's proposals with review status chips. */
export function Proposals() {
  const { t, language } = useLanguage();
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [failure, setFailure] = useState<FeedbackMessage | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api<Proposal[]>("station-proposals", { signal: controller.signal })
      .then((list) => {
        setProposals(Array.isArray(list) ? list : []);
        setFailure(null);
      })
      .catch((reason: unknown) => {
        if (!isAbort(reason)) setFailure(errorFeedback(reason));
      });
    return () => controller.abort();
  }, [attempt]);

  const proposeLink = (
    <Link href="/proposals/new" className={uiStyles.primary}>
      <MapPinPlus size={19} strokeWidth={2.2} aria-hidden />
      {t("Propose a station")}
    </Link>
  );

  return (
    <div className={styles.column}>
      {failure ? (
        <>
          {proposeLink}
          <div className={styles.actions}>
            <Feedback text={failure} error />
            <button type="button" className={styles.secondary} onClick={() => { setFailure(null); setAttempt((value) => value + 1); }}>{t("Retry")}</button>
          </div>
        </>
      ) : proposals ? (
        proposals.length === 0 ? (
          <Panel>
            <EmptyState
              icon={<MapPinPlus size={24} strokeWidth={2.2} />}
              title={t("No station proposals yet.")}
              message={t("Know a charger that is missing from the map? Suggest it and track its review here.")}
              action={proposeLink}
            />
          </Panel>
        ) : (
          <>
            {proposeLink}
            <ul className={styles.cardList}>
              {proposals.map((proposal) => (
                <li key={proposal.id}>
                  <Link href={"/proposals/" + proposal.id} className={cx(uiStyles.panel, styles.proposal)}>
                    <RowIcon><MapPin size={18} strokeWidth={2.2} /></RowIcon>
                    <span className={styles.proposalText}>
                      <span className={styles.headline} style={{ overflowWrap: "anywhere" }}>{proposal.station?.name}</span>
                      <StatusChip status={proposal.status} />
                      <span className={styles.caption}>{t("Submitted")} {dateTimeLabel(proposal.createdAt, language)}</span>
                    </span>
                    <ChevronRight size={18} strokeWidth={2.4} className={styles.chevron} aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )
      ) : (
        <Progress label="Loading proposals…" />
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
  const { t, language } = useLanguage();
  const params = useParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id.toLowerCase() : "";
  const valid = validId(id);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [failure, setFailure] = useState<FeedbackMessage | null>(valid ? null : "This proposal is no longer available.");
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
        if (!isAbort(reason)) setFailure(reason instanceof Error && reason.message === "invalid" ? "The proposal could not be read. Try again." : errorFeedback(reason));
      });
    return () => controller.abort();
  }, [id, valid, attempt]);

  if (!proposal) {
    return (
      <div className={styles.form}>
        {failure ? (
          <div className={styles.actions}>
            <Feedback text={failure} error />
            {valid && <button type="button" className={styles.secondary} onClick={() => { setFailure(null); setAttempt((value) => value + 1); }}>{t("Retry")}</button>}
            <Link href="/proposals" className={styles.textLink}>{t("Back to proposals")}</Link>
          </div>
        ) : (
          <Progress label="Loading proposal…" />
        )}
      </div>
    );
  }

  const { station } = proposal;
  return (
    <div className={styles.form}>
      <Panel>
        <div className={styles.proposalHero}>
          <h2 className={styles.proposalName}>{station.name}</h2>
          <p className={styles.muted} style={{ overflowWrap: "anywhere" }}>{station.address}</p>
          <span className={styles.labeled} style={{ alignItems: "center", justifyContent: "flex-start" }}>
            <span className="visually-hidden">{t("Review status")}</span>
            <StatusChip status={proposal.status} />
          </span>
        </div>
      </Panel>
      <Group header={t("Details")}>
        <Labeled label={t("Submitted")} value={dateTimeLabel(proposal.createdAt, language)} />
        {proposal.reviewedAt && <Labeled label={t("Reviewed")} value={dateTimeLabel(proposal.reviewedAt, language)} />}
        <Labeled label={t("Coordinates")} value={`${station.latitude}, ${station.longitude}`} />
        {proposal.status === "approved" && proposal.stationId && (
          <GroupRow>
            <Link href={"/?station=" + proposal.stationId} className={cx(styles.rowButton, styles.rowButtonStrong)}>
              <MapPin size={18} strokeWidth={2.2} aria-hidden />
              {t("View published station")}
              <ChevronRight size={18} strokeWidth={2.4} style={{ marginLeft: "auto" }} aria-hidden />
            </Link>
          </GroupRow>
        )}
      </Group>
      <Group header={t("Chargers")}>
        {station.chargers.map((charger, index) => (
          <GroupRow key={index}>
            <RowIcon><PlugZap size={18} strokeWidth={2.2} /></RowIcon>
            <div className={styles.rowStack} style={{ gap: 2 }}>
              <span className={styles.headline}>{charger.label}</span>
              <span className={styles.muted}>{charger.connectorTypes.map((type) => connectorLabel(type, language)).join(", ")}</span>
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
