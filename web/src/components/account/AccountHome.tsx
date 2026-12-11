"use client";

import { Car, ChevronRight, MapPin, MessagesSquare, ShieldCheck, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { Group, GroupLink } from "@/components/ui/Group";
import { useProfile } from "./useProfile";
import styles from "./account.module.css";

interface Destination {
  href: string;
  title: string;
  subtitle: string;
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

const SETTINGS: Destination[] = [
  { href: "/account/profile", title: "Profile and security", subtitle: "Profile, password, and sign-in", icon: ShieldCheck },
];

export function AccountHome() {
  const { profile } = useProfile();
  const initial = profile?.name.trim().charAt(0).toUpperCase();

  return (
    <nav className={styles.list} aria-label="Account">
      <Link href="/account/profile" className={styles.summary}>
        <span className={styles.avatar} aria-hidden>{initial || <ShieldCheck size={22} strokeWidth={2.2} />}</span>
        <span className={styles.summaryText}>
          <span className={styles.summaryName}>{profile?.name ?? "Your account"}</span>
          <span className={styles.summaryEmail}>{profile?.email ?? "Profile and security"}</span>
        </span>
        <ChevronRight size={18} strokeWidth={2.4} className={styles.summaryChevron} aria-hidden />
      </Link>

      <DestinationGroup header="Community" items={COMMUNITY} />
      <DestinationGroup header="Settings" items={SETTINGS} />
    </nav>
  );
}

function DestinationGroup({ header, items }: { header: string; items: Destination[] }) {
  return (
    <Group header={header}>
      {items.map(({ href, title, subtitle, icon: Icon, primary }) => (
        <GroupLink key={href} href={href} icon={<Icon size={18} strokeWidth={2.2} />} accent={primary} description={subtitle}>
          {title}
        </GroupLink>
      ))}
    </Group>
  );
}
