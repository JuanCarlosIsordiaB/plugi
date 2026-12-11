import { ArrowRight, Car, CircleUser, MapPin, MessagesSquare, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { cx } from "@/lib/cx";
import styles from "./account.module.css";

interface Tile {
  href: string;
  title: string;
  subtitle: string;
  icon: LucideIcon;
  accent: string;
  ink: string;
}

// Destinations from AccountHomeView.
const TILES: Tile[] = [
  { href: "/vehicles", title: "My vehicles", subtitle: "Manage your EV profile and registrations.", icon: Car, accent: "var(--lime)", ink: "var(--green)" },
  { href: "/proposals", title: "My proposals", subtitle: "Suggest a station and track its review.", icon: MapPin, accent: "var(--occupied)", ink: "var(--occupied-text)" },
  { href: "/contact", title: "Contact a driver", subtitle: "Look up a plate or VIN to send a message.", icon: MessagesSquare, accent: "var(--available)", ink: "var(--green)" },
  { href: "/account/profile", title: "Profile and security", subtitle: "Edit your profile and manage sign-in.", icon: CircleUser, accent: "var(--wash)", ink: "var(--muted)" },
];

export function AccountHome() {
  return (
    <nav className={styles.tiles} aria-label="Account">
      {TILES.map(({ href, title, subtitle, icon: Icon, accent, ink }, index) => (
        <Link key={href} href={href} className={cx(styles.tile, index === TILES.length - 1 && styles.tileSpaced)}>
          <span className={styles.tileIcon} style={{ background: accent, color: ink }} aria-hidden>
            <Icon size={23} strokeWidth={2} fill={Icon === CircleUser ? "none" : ink} stroke={Icon === CircleUser ? ink : accent} />
          </span>
          <span className={styles.tileText}>
            <span className={styles.tileTitle}>{title}</span>
            <span className={styles.tileSubtitle}>{subtitle}</span>
          </span>
          <ArrowRight size={14} strokeWidth={2.8} className={styles.tileArrow} style={{ color: ink }} aria-hidden />
        </Link>
      ))}
    </nav>
  );
}
