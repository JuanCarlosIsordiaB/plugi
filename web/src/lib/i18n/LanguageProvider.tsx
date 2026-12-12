"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { formatFeedback, type FeedbackMessage } from "../client";
import { copy, DEFAULT_LANGUAGE, isLanguage, LANGUAGE_STORAGE_KEY, localeFor, type CopyKey, type Language } from "./messages";

const LanguageContext = createContext<{ language: Language; setLanguage: (language: Language) => void } | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, updateLanguage] = useState<Language>(DEFAULT_LANGUAGE);

  useEffect(() => {
    function readLanguage(value: string | null) {
      const next = isLanguage(value) ? value : DEFAULT_LANGUAGE;
      updateLanguage(next);
      document.documentElement.lang = next;
    }

    try {
      readLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
    } catch {
      // The language switch remains usable when storage is blocked.
    }

    function onStorage(event: StorageEvent) {
      if (event.key === LANGUAGE_STORAGE_KEY || event.key === null) readLanguage(event.newValue);
    }

    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  function setLanguage(next: Language) {
    updateLanguage(next);
    document.documentElement.lang = next;
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    } catch {
      // Keep the new language for the current visit.
    }
  }

  return <LanguageContext.Provider value={{ language, setLanguage }}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("useLanguage must be used inside LanguageProvider.");
  const { language, setLanguage } = context;
  return {
    language,
    setLanguage,
    locale: localeFor(language),
    t: (key: CopyKey, ...values: (string | number)[]) => copy(language, key, ...values),
    feedback: (message: FeedbackMessage) => formatFeedback(language, message),
  };
}

export function Copy({ text }: { text: CopyKey }) {
  const { t } = useLanguage();
  return t(text);
}

export function PageTitle({ text, values = [] }: { text: CopyKey; values?: (string | number)[] }) {
  const { t } = useLanguage();
  return <title>{t(text, ...values) + " · Plugi"}</title>;
}
