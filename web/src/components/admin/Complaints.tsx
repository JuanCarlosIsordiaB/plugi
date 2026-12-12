"use client";

import { Flag, MapPin, MessageSquareWarning } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState, ErrorBox, Panel, Pill, Progress } from "@/components/ui/controls";
import {
  COMPLAINT_TOPICS, mailto, NOTE_LIMIT, plainText, QUEUE_LIMIT,
  type AdminComplaint, type ComplaintStatus, type MessageReport,
} from "@/lib/admin";
import { api, ApiError, type FeedbackMessage } from "@/lib/client";
import { cx } from "@/lib/cx";
import { dateTimeLabel } from "@/lib/i18n/format";
import type { CopyKey } from "@/lib/i18n/messages";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { useAdminAccess } from "./access";
import styles from "./admin.module.css";
import { LoadError, LoadMore, SectionTabs, useOutcome } from "./parts";
import { useAdminPages, useAdminResource } from "./useAdminData";

/** Complaints, message reports (?tab=messages), and a link to the photo report queue. */
export function Complaints() {
  const { t } = useLanguage();
  const messages = useSearchParams().get("tab") === "messages";
  return (
    <>
      <SectionTabs
        label={t("Complaint type")}
        items={[
          { href: "/admin/complaints", label: "General", current: !messages },
          { href: "/admin/complaints?tab=messages", label: "Messages", current: messages },
          { href: "/admin/photo-reports", label: "Photos", current: false },
        ]}
      />
      {messages ? <MessageReports /> : <GeneralComplaints />}
    </>
  );
}

const FILTERS: { status: ComplaintStatus; label: CopyKey }[] = [
  { status: "open", label: "Open" },
  { status: "resolved", label: "Resolved" },
];

/** GET /admin/complaints and POST /admin/complaints/:id/resolve. */
function GeneralComplaints() {
  const { t } = useLanguage();
  const { failure } = useAdminAccess();
  const [status, setStatus] = useState<ComplaintStatus>("open");
  const pages = useAdminPages<AdminComplaint>("admin/complaints?status=" + status, "complaints");
  const [resolving, setResolving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<FeedbackMessage | null>(null);
  const outcome = useOutcome();

  function choose(next: ComplaintStatus) {
    setStatus(next);
    setResolving(null);
    setActionError(null);
    outcome.clear();
  }

  async function resolve(id: string, note: string) {
    setBusy(true);
    setActionError(null);
    outcome.clear();
    try {
      await api(`admin/complaints/${id}/resolve`, { method: "POST", body: note ? { note } : {} });
      setResolving(null);
      pages.remove(id);
      outcome.announce("Complaint resolved.");
    } catch (reason) {
      if (reason instanceof ApiError && (reason.status === 409 || reason.status === 404)) {
        setResolving(null);
        pages.reload();
        outcome.announce("This item was already handled. The list was updated.");
      } else {
        setActionError(failure(reason));
      }
    } finally {
      setBusy(false);
    }
  }

  const { items } = pages;
  return (
    <>
      <div className={styles.segmented} role="group" aria-label={t("Complaint status")}>
        {FILTERS.map((filter) => (
          <button key={filter.status} type="button" className={cx(styles.segment, status === filter.status && styles.segmentOn)} aria-pressed={status === filter.status} disabled={busy} onClick={() => choose(filter.status)}>
            {t(filter.label)}
          </button>
        ))}
      </div>
      {outcome.node}
      {items && items.length > 0 && (
        <ul className={styles.cards}>
          {items.map((complaint) => (
            <ComplaintCard
              key={complaint.id}
              complaint={complaint}
              resolving={resolving === complaint.id}
              busy={busy}
              error={resolving === complaint.id ? actionError : null}
              onStart={() => {
                setResolving(complaint.id);
                setActionError(null);
                outcome.clear();
              }}
              onCancel={() => {
                setResolving(null);
                setActionError(null);
              }}
              onResolve={(note) => void resolve(complaint.id, note)}
            />
          ))}
        </ul>
      )}
      {items && items.length === 0 && !pages.cursor && (
        <Panel>
          <EmptyState
            icon={<Flag size={24} strokeWidth={2.2} />}
            title={status === "open" ? t("No open complaints") : t("No resolved complaints")}
            message={status === "open" ? t("Complaints sent from Support appear here.") : undefined}
          />
        </Panel>
      )}
      {pages.error ? <LoadError message={pages.error} onRetry={pages.retry} /> : !items && <Progress label="Loading complaints…" />}
      {!pages.error && <LoadMore cursor={pages.cursor} loading={pages.loadingMore} onLoad={() => void pages.loadMore()} />}
    </>
  );
}

function ComplaintCard({ complaint, resolving, busy, error, onStart, onCancel, onResolve }: {
  complaint: AdminComplaint;
  resolving: boolean;
  busy: boolean;
  error: FeedbackMessage | null;
  onStart: () => void;
  onCancel: () => void;
  onResolve: (note: string) => void;
}) {
  const { t, language } = useLanguage();
  const start = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (resolving || !returnFocus.current) return;
    returnFocus.current = false;
    start.current?.focus();
  }, [resolving]);

  return (
    <li className={styles.card} aria-busy={resolving && busy}>
      <div className={styles.cardMeta}>
        <Pill tone="neutral">{t(COMPLAINT_TOPICS[complaint.category])}</Pill>
        <span>{dateTimeLabel(complaint.createdAt, language)}</span>
      </div>
      <p className={styles.quote}>{complaint.message}</p>
      <p className={styles.links}>
        <Link href={"/admin/users/" + complaint.author.id}>{complaint.author.name}</Link>
        <a href={mailto(complaint.author.email)}>{complaint.author.email}</a>
        {complaint.station && (
          <Link href={"/?station=" + complaint.station.id}><MapPin size={14} strokeWidth={2.4} aria-hidden />{complaint.station.name}</Link>
        )}
      </p>
      {complaint.resolvedAt ? (
        <div className={styles.resolution}>
          <strong>{t("Resolved {0}", dateTimeLabel(complaint.resolvedAt, language))}</strong>
          {complaint.resolutionNote && <p>{complaint.resolutionNote}</p>}
        </div>
      ) : resolving ? (
        <ResolveForm
          busy={busy}
          error={error}
          onCancel={() => {
            returnFocus.current = true;
            onCancel();
          }}
          onResolve={onResolve}
        />
      ) : (
        <div className={styles.actions}>
          <button ref={start} type="button" className={styles.strong} disabled={busy} onClick={onStart}>{t("Resolve")}</button>
        </div>
      )}
    </li>
  );
}

function ResolveForm({ busy, error, onCancel, onResolve }: { busy: boolean; error: FeedbackMessage | null; onCancel: () => void; onResolve: (note: string) => void }) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState("");
  const note = plainText(draft);
  const over = note.length > NOTE_LIMIT;
  const id = useId();
  return (
    <form
      className={styles.resolveForm}
      onSubmit={(event) => {
        event.preventDefault();
        if (!over && !busy) onResolve(note);
      }}
    >
      <label htmlFor={id}>{t("Internal note (optional)")}</label>
      <textarea id={id} rows={3} autoFocus value={draft} disabled={busy} aria-describedby={id + "-hint"} aria-invalid={over || undefined} onChange={(event) => setDraft(event.target.value)} />
      <p id={id + "-hint"} className={cx(styles.hint, over && styles.hintOver)}>{note.length}/{NOTE_LIMIT} · {t("Only administrators see this note. The author is not notified.")}</p>
      {error && <ErrorBox>{error}</ErrorBox>}
      <div className={styles.actions}>
        <button type="submit" className={styles.strong} disabled={busy || over}>{busy ? t("Saving…") : t("Mark as resolved")}</button>
        <button type="button" disabled={busy} onClick={onCancel}>{t("Cancel")}</button>
      </div>
    </form>
  );
}

type MessageAction = "dismiss" | "hide" | "suspend";

const REASONS: Record<string, CopyKey> = { abuse: "Abuse", spam: "Spam", other: "Other" };
const MESSAGE_OUTCOMES: Record<MessageAction, CopyKey> = {
  dismiss: "Report dismissed.",
  hide: "Message hidden.",
  suspend: "Message hidden and author suspended.",
};

/** GET /admin/vehicle-contact/reports and POST /admin/vehicle-contact/reports/:id/resolve. */
function MessageReports() {
  const { t, language } = useLanguage();
  const { failure } = useAdminAccess();
  const { data, error, reload, update } = useAdminResource<{ reports: MessageReport[] }>("admin/vehicle-contact/reports");
  const [confirming, setConfirming] = useState<{ id: string; action: "hide" | "suspend" } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<FeedbackMessage | null>(null);
  const outcome = useOutcome();
  const reports = data?.reports ?? null;

  async function resolve(id: string, action: MessageAction) {
    setConfirming(null);
    setBusy(id);
    setActionError(null);
    outcome.clear();
    try {
      await api(`admin/vehicle-contact/reports/${id}/resolve`, { method: "POST", body: { action } });
      update((current) => ({ reports: current.reports.filter((item) => item.id !== id) }));
      if (reports?.length === 1) reload();
      outcome.announce(MESSAGE_OUTCOMES[action]);
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 404) {
        reload();
        outcome.announce("This item was already handled. The list was updated.");
      } else {
        setActionError(failure(reason));
      }
    } finally {
      setBusy(null);
    }
  }

  const suspending = confirming?.action === "suspend";
  return (
    <>
      {outcome.node}
      {actionError && <ErrorBox>{actionError}</ErrorBox>}
      {error && <LoadError message={error} onRetry={reload} />}
      {reports ? reports.length === 0 ? (
        <Panel><EmptyState icon={<MessageSquareWarning size={24} strokeWidth={2.2} />} title={t("No message reports")} message={t("Messages that drivers report appear here.")} /></Panel>
      ) : (
        <>
          {reports.length >= QUEUE_LIMIT && <p className={styles.sectionNote}>{t("Showing the {0} oldest items.", QUEUE_LIMIT)}</p>}
          <ul className={styles.cards}>
            {reports.map((report) => (
              <li key={report.id} className={styles.card} aria-busy={busy === report.id}>
                <div className={styles.cardMeta}>
                  <Pill tone="neutral">{t("Reason: {0}", Object.hasOwn(REASONS, report.reason) ? t(REASONS[report.reason]) : report.reason)}</Pill>
                  <span>{t("Reported {0}", dateTimeLabel(report.createdAt, language))}</span>
                </div>
                <p className={styles.quote}>{report.message}</p>
                <div className={styles.actions}>
                  <button type="button" disabled={busy !== null} onClick={() => void resolve(report.id, "dismiss")}>{t("Dismiss")}</button>
                  <button type="button" disabled={busy !== null} onClick={() => setConfirming({ id: report.id, action: "hide" })}>{t("Hide message")}</button>
                  <button type="button" className={styles.danger} disabled={busy !== null} onClick={() => setConfirming({ id: report.id, action: "suspend" })}>{t("Suspend author")}</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : !error && <Progress label="Loading reports…" />}

      <ConfirmDialog
        open={confirming !== null}
        title={suspending ? t("Suspend this author?") : t("Hide this message?")}
        message={suspending ? t("The message is hidden and its author can no longer send or receive driver messages.") : t("The message will no longer appear in the conversation.")}
        confirmLabel={suspending ? t("Suspend") : t("Hide")}
        onConfirm={() => confirming && void resolve(confirming.id, confirming.action)}
        onCancel={() => setConfirming(null)}
      />
    </>
  );
}
