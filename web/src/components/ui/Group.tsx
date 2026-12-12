import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import styles from "./ui.module.css";

/** Card section with an optional title and footnote, like the map drawer's panels. */
export function Group({ header, footer, children }: { header?: string; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.group}>
      {header && <h2 className={styles.groupHeader}>{header}</h2>}
      <div className={styles.groupBody}>{children}</div>
      {footer && <div className={styles.groupFooter}>{footer}</div>}
    </section>
  );
}

export function GroupRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx(styles.groupRow, className)}>{children}</div>;
}

/** Icon tile used at the start of rows; `accent` uses the brand lime like the drawer's count badge. */
export function RowIcon({ children, accent }: { children: ReactNode; accent?: boolean }) {
  return <span className={cx(styles.rowIcon, accent && styles.rowIconAccent)} aria-hidden>{children}</span>;
}

/** Navigation row: icon tile, title, optional secondary line, and a trailing value and chevron. */
export function GroupLink({ href, icon, accent, description, value, children }: {
  href: string;
  icon?: ReactNode;
  accent?: boolean;
  description?: string;
  value?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={cx(styles.groupRow, styles.groupAction)}>
      {icon && <RowIcon accent={accent}>{icon}</RowIcon>}
      <span className={styles.rowText}>
        <span className={styles.rowTitle}>{children}</span>
        {description && <span className={styles.rowDescription}>{description}</span>}
      </span>
      {value && <span className={styles.rowValue}>{value}</span>}
      <ChevronRight size={18} strokeWidth={2.4} className={styles.rowChevron} aria-hidden />
    </Link>
  );
}

export function GroupButton({ onClick, children, destructive, disabled, "aria-haspopup": hasPopup }: {
  onClick: () => void;
  children: ReactNode;
  destructive?: boolean;
  disabled?: boolean;
  "aria-haspopup"?: "dialog";
}) {
  return (
    <button type="button" className={cx(styles.groupRow, styles.groupAction, styles.groupButton, destructive && styles.destructive)} onClick={onClick} disabled={disabled} aria-haspopup={hasPopup}>
      {children}
    </button>
  );
}

/** Port of AccountField: a caption label above an inline input row. */
export function AccountField({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className={cx(styles.groupRow, styles.accountField)}>
      <label className={styles.accountFieldLabel} htmlFor={htmlFor}>{label}</label>
      {children}
    </div>
  );
}

export const groupStyles = styles;
