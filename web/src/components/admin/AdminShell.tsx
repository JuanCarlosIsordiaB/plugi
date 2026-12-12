"use client";

import { ArrowLeft, Flag, Images, LayoutDashboard, MapPin, MapPinPlus, ShieldAlert, UserRound, Users, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { Suspense, useEffect, useRef, type ReactNode } from "react";
import { AccountGate } from "@/components/account/AccountGate";
import { CapsuleButton, EmptyState, Panel, Progress } from "@/components/ui/controls";
import { cx } from "@/lib/cx";
import type { CopyKey } from "@/lib/i18n/messages";
import { PageTitle, useLanguage } from "@/lib/i18n/LanguageProvider";
import { useSession } from "@/lib/session";
import { AdminAccessProvider, useAdminAccess } from "./access";
import styles from "./admin.module.css";

interface Section {
  href: string;
  label: CopyKey;
  icon: LucideIcon;
  /** Route segments under /admin that belong to this section; null is /admin itself. */
  segments: (string | null)[];
}

const SECTIONS: Section[] = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard, segments: [null] },
  { href: "/admin/users", label: "Users", icon: Users, segments: ["users"] },
  { href: "/admin/stations", label: "Stations", icon: MapPin, segments: ["stations"] },
  { href: "/admin/proposals", label: "Proposals", icon: MapPinPlus, segments: ["proposals"] },
  { href: "/admin/complaints", label: "Complaints", icon: Flag, segments: ["complaints"] },
  { href: "/admin/photos", label: "Photos", icon: Images, segments: ["photos", "photo-reports"] },
];

function CurrentNav() {
  const segment = useSelectedLayoutSegment();
  const list = useRef<HTMLUListElement>(null);

  // On phones the tabs scroll sideways; keep the current one in view without moving the page.
  useEffect(() => {
    const element = list.current;
    const current = element?.querySelector<HTMLElement>('[aria-current="page"]');
    if (element && current) element.scrollLeft = current.offsetLeft - (element.clientWidth - current.offsetWidth) / 2;
  }, [segment]);

  return <NavList ref={list} isCurrent={(section) => section.segments.includes(segment)} />;
}

function NavList({ ref, isCurrent }: { ref?: React.Ref<HTMLUListElement>; isCurrent: (section: Section) => boolean }) {
  const { t } = useLanguage();
  return (
    <ul className={styles.navList} ref={ref}>
      {SECTIONS.map((section) => {
        const current = isCurrent(section);
        const Icon = section.icon;
        return (
          <li key={section.href}>
            <Link href={section.href} className={cx(styles.navLink, current && styles.navLinkOn)} aria-current={current ? "page" : undefined}>
              <Icon size={18} strokeWidth={2.2} aria-hidden />
              {t(section.label)}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function AdminNav() {
  const { t } = useLanguage();
  return (
    <nav className={styles.nav} aria-label={t("Administration")}>
      <Suspense fallback={<NavList isCurrent={() => false} />}>
        <CurrentNav />
      </Suspense>
    </nav>
  );
}

function Forbidden() {
  const { t } = useLanguage();
  const { retry } = useAdminAccess();
  return (
    <div className={styles.forbidden}>
      <PageTitle text="Administration" />
      <Panel>
        <h1 className="visually-hidden">{t("Administration")}</h1>
        <div role="alert">
          <EmptyState
            icon={<ShieldAlert size={24} strokeWidth={2.2} />}
            title={t("Administrators only")}
            message={t("The administration area is available to Plugi administrators. If you need access, contact the team.")}
          />
        </div>
        <CapsuleButton tone="tonal" onClick={retry}>{t("Retry")}</CapsuleButton>
      </Panel>
    </div>
  );
}

/** Frame for every /admin route: brand bar, section navigation and the forbidden state. */
export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <AdminAccessProvider>
      <ShellFrame>{children}</ShellFrame>
    </AdminAccessProvider>
  );
}

function ShellFrame({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const { status } = useSession();
  const { denied } = useAdminAccess();
  const showNav = status === "signedIn" && !denied;
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.headerRow}>
          <div className={styles.brand}>
            <Image src="/mascot/mascot.png" alt="" width={34} height={34} unoptimized />
            <span>Plugi</span>
            <span className={styles.brandArea}>{t("Administration")}</span>
          </div>
          <div className={styles.headerLinks}>
            <Link href="/" className={styles.headerLink} aria-label={t("Back to map")}>
              <ArrowLeft size={17} strokeWidth={2.4} aria-hidden />
              <span className={styles.headerLabel}>{t("Map")}</span>
            </Link>
            <Link href="/account" className={styles.headerLink} aria-label={t("Account")}>
              <UserRound size={17} strokeWidth={2.4} aria-hidden />
              <span className={styles.headerLabel}>{t("Account")}</span>
            </Link>
          </div>
        </div>
      </header>
      <div className={cx(styles.frame, showNav && styles.frameWithNav)}>
        {showNav && <AdminNav />}
        <main className={styles.main}>{denied ? <Forbidden /> : children}</main>
      </div>
    </div>
  );
}

/** Heading and account check shared by the administration screens. */
export function AdminPage({ title, subtitle, back, children }: {
  title: CopyKey;
  subtitle?: CopyKey;
  back?: { href: string; label: CopyKey };
  children: ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        {back && (
          <Link href={back.href} className={styles.backLink}>
            <ArrowLeft size={16} strokeWidth={2.4} aria-hidden />
            {t(back.label)}
          </Link>
        )}
        <h1>{t(title)}</h1>
        {subtitle && <p>{t(subtitle)}</p>}
      </div>
      {/* Screens read the URL (params, ?tab=), which is only known at request time. */}
      <Suspense fallback={<Progress label="Checking your account…" />}>
        <AccountGate>{children}</AccountGate>
      </Suspense>
    </div>
  );
}
