"use client";

import { Search, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CapsuleButton, ErrorBox } from "@/components/ui/controls";
import type { FeedbackMessage } from "@/lib/client";
import { cx } from "@/lib/cx";
import { SEARCH_LIMIT } from "@/lib/admin";
import type { CopyKey } from "@/lib/i18n/messages";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import styles from "./admin.module.css";

const SEARCH_DELAY = 350;

/** Search box that runs shortly after typing stops, or right away on Enter. */
export function SearchField({ label, onSearch }: { label: string; onSearch: (query: string) => void }) {
  const { t } = useLanguage();
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const id = useId();

  useEffect(() => {
    const timer = setTimeout(() => onSearch(draft.trim()), SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [draft, onSearch]);

  return (
    <form
      role="search"
      className={styles.search}
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(draft.trim());
      }}
    >
      <Search size={18} strokeWidth={2.2} aria-hidden />
      <label htmlFor={id} className="visually-hidden">{label}</label>
      <input
        ref={input}
        id={id}
        type="text"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={SEARCH_LIMIT}
        placeholder={label}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      {draft && (
        <button
          type="button"
          className={styles.searchClear}
          aria-label={t("Clear search")}
          onClick={() => {
            setDraft("");
            onSearch("");
            input.current?.focus();
          }}
        >
          <X size={17} strokeWidth={2.4} aria-hidden />
        </button>
      )}
    </form>
  );
}

export function LoadError({ message, onRetry }: { message: FeedbackMessage; onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <div className={styles.loadError}>
      <ErrorBox>{message}</ErrorBox>
      <CapsuleButton tone="tonal" onClick={onRetry}>{t("Retry")}</CapsuleButton>
    </div>
  );
}

export function LoadMore({ cursor, loading, onLoad }: { cursor: string | null; loading: boolean; onLoad: () => void }) {
  const { t } = useLanguage();
  if (!cursor) return null;
  return <CapsuleButton tone="tonal" className={styles.loadMore} pending={loading} pendingLabel="Loading…" onClick={onLoad}>{t("Load more")}</CapsuleButton>;
}

/** Announces the outcome of an action and receives focus, since the button that started it is usually gone. */
export function useOutcome() {
  const { t } = useLanguage();
  const [text, setText] = useState<CopyKey | null>(null);
  const ref = useRef<HTMLParagraphElement>(null);
  return {
    announce: (message: CopyKey) => {
      setText(message);
      ref.current?.focus({ preventScroll: true });
    },
    clear: () => setText(null),
    node: <p ref={ref} tabIndex={-1} role="status" className={cx(styles.outcome, text && styles.outcomeOn)}>{text && t(text)}</p>,
  };
}

export interface TabItem {
  href: string;
  label: CopyKey;
  current: boolean;
}

/** Segmented links between related queues. */
export function SectionTabs({ label, items }: { label: string; items: TabItem[] }) {
  const { t } = useLanguage();
  return (
    <nav className={styles.tabs} aria-label={label}>
      {items.map((item) => (
        <Link key={item.href} href={item.href} className={cx(styles.tab, item.current && styles.tabOn)} aria-current={item.current ? "page" : undefined}>
          {t(item.label)}
        </Link>
      ))}
    </nav>
  );
}

/** A caption and its value, stacked. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.fact}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
