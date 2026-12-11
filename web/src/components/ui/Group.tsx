import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import styles from "./ui.module.css";

/** iOS inset-grouped list section. */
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

export function GroupLink({ href, icon, children }: { href: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <Link href={href} className={styles.groupRow}>
      {icon && <span className={styles.rowIcon} aria-hidden>{icon}</span>}
      <span>{children}</span>
      <ChevronRight size={18} className={styles.rowChevron} aria-hidden />
    </Link>
  );
}

export function GroupButton({ onClick, children, destructive, disabled }: { onClick: () => void; children: ReactNode; destructive?: boolean; disabled?: boolean }) {
  return (
    <button type="button" className={cx(styles.groupRow, destructive && styles.destructive)} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

/** Port of AccountField: a caption label above an inline input row. */
export function AccountField({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className={cx(styles.groupRow, styles.accountField)} style={{ alignItems: "stretch" }}>
      <label className={styles.accountFieldLabel} htmlFor={htmlFor}>{label}</label>
      {children}
    </div>
  );
}

export const groupStyles = styles;
