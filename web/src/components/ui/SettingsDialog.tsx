"use client";

import { useId } from "react";
import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { Sheet } from "./Sheet";
import styles from "./ui.module.css";

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { language, setLanguage, t } = useLanguage();
  const name = useId();

  return (
    <Sheet open={open} title={t("Settings")} onClose={onClose}>
      <div className={styles.settingsSheet}>
        <fieldset className={styles.languageSelector}>
          <legend>{t("Language")}</legend>
          <label className={styles.languageOption}>
            <input type="radio" name={name} checked={language === "es"} onChange={() => setLanguage("es")} />
            <span lang="es-MX">Español</span>
          </label>
          <label className={styles.languageOption}>
            <input type="radio" name={name} checked={language === "en"} onChange={() => setLanguage("en")} />
            <span lang="en">English</span>
          </label>
        </fieldset>
      </div>
    </Sheet>
  );
}
