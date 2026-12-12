"use client";

import type { CopyKey } from "@/lib/i18n/messages";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { Car, ChevronRight, Languages, LayoutDashboard, MapPin, MessagesSquare, ShieldCheck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Group, GroupButton, GroupLink, groupStyles, RowIcon } from "@/components/ui/Group";
import { SettingsDialog } from "@/components/ui/SettingsDialog";
import { useProfile } from "./useProfile";
import styles from "./account.module.css";

interface Destination {
  href: string;
  title: CopyKey;
  subtitle: CopyKey;
  icon: LucideIcon;
  /** Highlights the primary destination with the brand lime, like the drawer's count badge. */
  primary?: boolean;
}

// Destinations from AccountHomeView.
const COMMUNITY: Destination[] = [
  { href: "/vehicles", title: "My vehicles", subtitle: "Your EV profile and registrations", icon: Car, primary: true },
  { href: "/proposals", title: "My proposals", subtitle: "Suggest a station and track its review", icon: MapPin },
  { href: "/contact", title: "Contact a driver", subtitle: "Message a driver by plate or VIN", icon: MessagesSquare },
];

const ADMINISTRATION: Destination[] = [
  { href: "/admin", title: "Administration", subtitle: "Users, stations, proposals, complaints, and photos", icon: LayoutDashboard },
];

export function AccountHome() {
  const { t } = useLanguage();
  const { profile } = useProfile();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const initial = profile?.name.trim().charAt(0).toUpperCase();

  return (
    <nav className={styles.list} aria-label={t("Account")}>
      <Link href="/account/profile" className={styles.summary}>
        <span className={styles.avatar} aria-hidden>{initial || <ShieldCheck size={22} strokeWidth={2.2} />}</span>
        <span className={styles.summaryText}>
          <span className={styles.summaryName}>{profile?.name ?? t("Your account")}</span>
          <span className={styles.summaryEmail}>{profile?.email ?? t("Profile and security")}</span>
        </span>
        <ChevronRight size={18} strokeWidth={2.4} className={styles.summaryChevron} aria-hidden />
      </Link>

      <DestinationGroup header={t("Community")} items={COMMUNITY} />
      {profile?.isAdmin === true && <DestinationGroup header={t("Administration")} items={ADMINISTRATION} />}
      <Group header={t("Settings")}>
        <GroupLink
          href="/account/profile"
          icon={<ShieldCheck size={18} strokeWidth={2.2} />}
          description={t("Profile, password, and sign-in")}
        >
          {t("Profile and security")}
        </GroupLink>
        <GroupButton onClick={() => setSettingsOpen(true)} aria-haspopup="dialog">
          <RowIcon><Languages size={18} strokeWidth={2.2} /></RowIcon>
          <span className={groupStyles.rowText}><span className={groupStyles.rowTitle}>{t("Language")}</span></span>
          <ChevronRight size={18} strokeWidth={2.4} className={groupStyles.rowChevron} aria-hidden />
        </GroupButton>
      </Group>
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </nav>
  );
}

function DestinationGroup({ header, items }: { header: string; items: Destination[] }) {
  const { t } = useLanguage();
  return (
    <Group header={header}>
      {items.map(({ href, title, subtitle, icon: Icon, primary }) => (
        <GroupLink key={href} href={href} icon={<Icon size={18} strokeWidth={2.2} />} accent={primary} description={t(subtitle)}>
          {t(title)}
        </GroupLink>
      ))}
    </Group>
  );
}
