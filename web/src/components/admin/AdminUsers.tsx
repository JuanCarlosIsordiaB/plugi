"use client";

import { ChevronRight, SearchX } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { CapsuleButton, EmptyState, ErrorBox, Panel, Pill, Progress } from "@/components/ui/controls";
import { fullName, mailto, type AdminUserDetail, type AdminUserSummary, type SignInMethod, type SuspensionScope } from "@/lib/admin";
import { api, ApiError, type FeedbackMessage } from "@/lib/client";
import { validId } from "@/lib/contact";
import { cx } from "@/lib/cx";
import { dateTimeLabel } from "@/lib/i18n/format";
import type { CopyKey } from "@/lib/i18n/messages";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { useSession } from "@/lib/session";
import { useAdminAccess } from "./access";
import styles from "./admin.module.css";
import { Fact, LoadError, LoadMore, SearchField, useOutcome } from "./parts";
import { useAdminPages, useAdminResource } from "./useAdminData";

function UserBadges({ user }: { user: AdminUserSummary }) {
  const { t } = useLanguage();
  if (!user.isAdmin && !user.suspensions.contact && !user.suspensions.photos) return null;
  return (
    <span className={styles.badges}>
      {user.isAdmin && <Pill tone="available">{t("Administrator")}</Pill>}
      {user.suspensions.contact && <Pill tone="failure">{t("Messages suspended")}</Pill>}
      {user.suspensions.photos && <Pill tone="failure">{t("Photos suspended")}</Pill>}
    </span>
  );
}

/** GET /admin/users with search and cursor pages. */
export function AdminUsers() {
  const { t, language } = useLanguage();
  const [query, setQuery] = useState("");
  const pages = useAdminPages<AdminUserSummary>("admin/users" + (query ? "?q=" + encodeURIComponent(query) : ""), "users");
  const { items, previous } = pages;
  const shown = items ?? previous;

  return (
    <>
      <SearchField label={t("Search by name or email")} onSearch={setQuery} />
      <p className="visually-hidden" role="status">{items ? items.length === 1 ? t("1 result shown") : t("{0} results shown", items.length) : ""}</p>
      {shown && shown.length > 0 && (
        <ul className={cx(styles.rows, !items && styles.stale)} aria-busy={!items}>
          {shown.map((user) => (
            <li key={user.id}>
              <Link href={"/admin/users/" + user.id} className={styles.userRow}>
                <span className={styles.userName}>
                  <strong>{fullName(user)}</strong>
                  <span>{user.email}</span>
                  <UserBadges user={user} />
                </span>
                <span className={styles.userDate}><span>{t("Joined")}</span>{dateTimeLabel(user.createdAt, language)}</span>
                <span className={styles.userDate}><span>{t("Last active")}</span>{user.lastActiveAt ? dateTimeLabel(user.lastActiveAt, language) : t("No active session")}</span>
                <ChevronRight size={18} strokeWidth={2.4} className={styles.chevron} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {items && items.length === 0 && (
        <Panel><EmptyState icon={<SearchX size={24} strokeWidth={2.2} />} title={t("No users found")} message={query ? t("Try another name or email.") : undefined} /></Panel>
      )}
      {pages.error ? <LoadError message={pages.error} onRetry={pages.retry} /> : !shown && <Progress label="Loading users…" />}
      {!pages.error && <LoadMore cursor={pages.cursor} loading={pages.loadingMore} onLoad={() => void pages.loadMore()} />}
    </>
  );
}

const METHODS: Record<SignInMethod, CopyKey> = { password: "Password", google: "Google", apple: "Apple" };

const COUNTS: { key: keyof AdminUserDetail["counts"]; label: CopyKey }[] = [
  { key: "activeSessions", label: "Active sessions" },
  { key: "statusReports", label: "Status reports" },
  { key: "proposals", label: "Proposals" },
  { key: "photos", label: "Photos" },
  { key: "contactVehicles", label: "Vehicles registered for messages" },
  { key: "complaints", label: "Complaints" },
];

interface Restriction {
  scope: SuspensionScope;
  title: CopyKey;
  description: CopyKey;
  suspendTitle: CopyKey;
  suspendMessage: CopyKey;
  restoreTitle: CopyKey;
  restoreMessage: CopyKey;
  suspended: CopyKey;
  restored: CopyKey;
}

const RESTRICTIONS: Restriction[] = [
  {
    scope: "contact",
    title: "Driver messages",
    description: "Suspending stops this account from sending and receiving driver messages.",
    suspendTitle: "Suspend messages for this user?",
    suspendMessage: "They can no longer send or receive driver messages.",
    restoreTitle: "Restore messages for this user?",
    restoreMessage: "They will be able to send and receive driver messages again.",
    suspended: "Messages suspended for this user.",
    restored: "Messages restored for this user.",
  },
  {
    scope: "photos",
    title: "Station and charger photos",
    description: "Suspending stops uploads and hides this account's published photos. Restoring allows uploads again, but hidden photos stay hidden until you review them in Photos.",
    suspendTitle: "Suspend photos for this user?",
    suspendMessage: "They can no longer upload photos, and their published photos are hidden.",
    restoreTitle: "Restore photos for this user?",
    restoreMessage: "They will be able to upload photos again. Hidden photos are not republished; review them in Photos.",
    suspended: "Photos suspended for this user.",
    restored: "Photo uploads restored for this user. Hidden photos stay hidden.",
  },
];

/** GET /admin/users/:id and POST /admin/users/:id/suspensions. */
export function AdminUser() {
  const { id: raw } = useParams<{ id: string }>();
  const id = raw.toLowerCase();
  if (!validId(id)) return <UserMissing />;
  return <UserDetail key={id} id={id} />;
}

function UserMissing() {
  const { t } = useLanguage();
  return <Panel><EmptyState icon={<SearchX size={24} strokeWidth={2.2} />} title={t("User not found")} message={t("The account may have been deleted.")} /></Panel>;
}

function UserDetail({ id }: { id: string }) {
  const { t, language, locale } = useLanguage();
  const { session } = useSession();
  const { failure } = useAdminAccess();
  const { data: user, error, reload, update } = useAdminResource<AdminUserDetail>("admin/users/" + id);
  const [confirming, setConfirming] = useState<Restriction | null>(null);
  const [saving, setSaving] = useState<SuspensionScope | null>(null);
  const [actionError, setActionError] = useState<FeedbackMessage | null>(null);
  const outcome = useOutcome();

  if (!user) {
    if (error instanceof ApiError && error.status === 404) return <UserMissing />;
    return error ? <LoadError message={error} onRetry={reload} /> : <Progress label="Loading user…" />;
  }

  async function save(restriction: Restriction, suspended: boolean) {
    const { scope } = restriction;
    setConfirming(null);
    setSaving(scope);
    setActionError(null);
    outcome.clear();
    try {
      const result = await api<AdminUserDetail>(`admin/users/${id}/suspensions`, { method: "POST", body: { scope, suspended } });
      update(() => result);
      outcome.announce(suspended ? restriction.suspended : restriction.restored);
    } catch (reason) {
      setActionError(failure(reason));
    } finally {
      setSaving(null);
    }
  }

  const own = session?.user.id === user.id;
  // Moderation queues can still suspend an administrator, so an existing suspension can always be lifted.
  const exempt = own || user.isAdmin;
  const restoring = confirming ? user.suspensions[confirming.scope] : false;
  return (
    <>
      <section className={styles.profile}>
        <span className={styles.avatar} aria-hidden>{user.name.trim().charAt(0).toUpperCase()}</span>
        <div className={styles.profileText}>
          <h2>{fullName(user)}</h2>
          <a href={mailto(user.email)}>{user.email}</a>
          <UserBadges user={user} />
        </div>
      </section>
      {error && <LoadError message={error} onRetry={reload} />}

      <div className={styles.columns}>
        <section className={styles.card} aria-labelledby="user-profile">
          <h2 id="user-profile">{t("Profile")}</h2>
          <dl className={styles.facts}>
            <Fact label={t("Joined")}>{dateTimeLabel(user.createdAt, language)}</Fact>
            <Fact label={t("Last active")}>{user.lastActiveAt ? dateTimeLabel(user.lastActiveAt, language) : t("No active session")}</Fact>
            <Fact label={t("Country")}>{user.country || t("Not provided")}</Fact>
            <Fact label={t("Language")}>{user.language || t("Not provided")}</Fact>
            <Fact label={t("Sign-in methods")}>{user.signInMethods.length > 0 ? user.signInMethods.map((method) => t(METHODS[method])).join(", ") : t("None")}</Fact>
            <Fact label={t("Two-factor authentication")}>{user.twoFactorEnabled ? t("Enabled") : t("Disabled")}</Fact>
          </dl>
        </section>
        <section className={styles.card} aria-labelledby="user-activity">
          <h2 id="user-activity">{t("Activity")}</h2>
          <dl className={styles.facts}>
            {COUNTS.map(({ key, label }) => <Fact key={key} label={t(label)}><span className={styles.figure}>{user.counts[key].toLocaleString(locale)}</span></Fact>)}
          </dl>
        </section>
      </div>

      <section className={styles.card} aria-labelledby="user-restrictions">
        <h2 id="user-restrictions">{t("Restrictions")}</h2>
        {outcome.node}
        {actionError && <ErrorBox>{actionError}</ErrorBox>}
        {exempt && <p className={styles.sectionNote}>{own ? t("You can't restrict your own account.") : t("Administrator accounts can't be restricted.")}</p>}
        {RESTRICTIONS.filter(({ scope }) => !exempt || user.suspensions[scope]).map((restriction) => {
          const suspended = user.suspensions[restriction.scope];
          return (
            <div key={restriction.scope} className={styles.restriction}>
              <div>
                <h3>{t(restriction.title)} <Pill tone={suspended ? "failure" : "available"}>{suspended ? t("Suspended") : t("Allowed")}</Pill></h3>
                <p id={"restriction-" + restriction.scope}>{t(restriction.description)}</p>
              </div>
              <CapsuleButton
                tone={suspended ? "tonal" : "danger"}
                className={styles.compact}
                pending={saving === restriction.scope}
                pendingLabel="Saving…"
                disabled={saving !== null}
                aria-label={t(suspended ? "Restore: {0}" : "Suspend: {0}", t(restriction.title))}
                aria-describedby={"restriction-" + restriction.scope}
                onClick={() => setConfirming(restriction)}
              >
                {suspended ? t("Restore") : t("Suspend")}
              </CapsuleButton>
            </div>
          );
        })}
      </section>

      <ConfirmDialog
        open={confirming !== null}
        title={confirming ? t(restoring ? confirming.restoreTitle : confirming.suspendTitle) : ""}
        message={confirming ? t(restoring ? confirming.restoreMessage : confirming.suspendMessage) : ""}
        confirmLabel={restoring ? t("Restore") : t("Suspend")}
        destructive={!restoring}
        onConfirm={() => confirming && void save(confirming, !restoring)}
        onCancel={() => setConfirming(null)}
      />
    </>
  );
}
