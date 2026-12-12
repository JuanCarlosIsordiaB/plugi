"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import type { CopyKey } from "@/lib/i18n/messages";
import { ArrowLeft, ArrowRight, CircleQuestionMark, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import styles from "./charging-guide.module.css";
import headerStyles from "./home.module.css";

const steps = [
  {
    title: "Find an available charger",
    description: "Check the map before you head out. Open a station to see which of its chargers are available.",
  },
  {
    title: "Report the charger's status",
    description: "When you arrive, report whether the charger is available, occupied, or out of service.",
  },
  {
    title: "Set a charging timer",
    description: "When you report a charger as occupied, enter how long you expect to use it so other drivers know when it may be free.",
  },
  {
    title: "Ask when the charger will be free",
    description: "Sign in and open Messages → New message. Enter a Mexican plate or VIN. If your phone supports it, scan and paste the text. If the vehicle is registered for Plugi messages, ask when charging will end.",
  },
] satisfies readonly { title: CopyKey; description: CopyKey }[];

export function ChargingGuide() {
  const { t } = useLanguage();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const current = steps[step];
  const last = step === steps.length - 1;
  const illustration = `/guide/${step + 1}`;
  const still = illustration + "-still.png";

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  function goToStep(next: number) {
    if (next === 0) nextButton.current?.focus();
    setStep(next);
    body.current?.scrollTo({ top: 0 });
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={headerStyles.headerButton}
        aria-label={t("Charging guide")}
        aria-haspopup="dialog"
        onClick={() => {
          setStep(0);
          setOpen(true);
        }}
      >
        <span><CircleQuestionMark size={21} strokeWidth={1.9} aria-hidden /></span>
      </button>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby={id + "-title"}
        aria-describedby={id + "-step"}
        onCancel={(event) => {
          event.preventDefault();
          setOpen(false);
        }}
        onClose={() => trigger.current?.focus()}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
      >
        {open && (
          <div className={styles.panel}>
            <div className={styles.bar}>
              <h2 id={id + "-title"}>{t("Charging guide")}</h2>
              <button type="button" className={styles.close} aria-label={t("Close")} onClick={() => setOpen(false)} autoFocus>
                <X size={22} aria-hidden />
              </button>
            </div>
            <div ref={body} className={styles.body}>
              <picture key={step} className={styles.illustration}>
                <source media="(prefers-reduced-motion: reduce)" srcSet={still} />
                <Image src={illustration + ".webp"} alt="" width={576} height={384} loading="eager" unoptimized />
              </picture>
              <div className={styles.progress} aria-hidden="true">
                {steps.map(({ title }, index) => <span key={title} data-complete={index <= step} />)}
              </div>
              <div id={id + "-step"} className={styles.copy} aria-live="polite" aria-atomic="true">
                <p className={styles.step}>{t("Step {0} of {1}", step + 1, steps.length)}</p>
                <h3>{t(current.title)}</h3>
                <p>{t(current.description)}</p>
              </div>
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.back} disabled={step === 0} onClick={() => goToStep(step - 1)}>
                <ArrowLeft size={17} aria-hidden />
                {t("Back")}
              </button>
              <button
                ref={nextButton}
                type="button"
                className={styles.next}
                onClick={() => last ? setOpen(false) : goToStep(step + 1)}
              >
                {t(last ? "Done" : "Next")}
                {!last && <ArrowRight size={17} aria-hidden />}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
