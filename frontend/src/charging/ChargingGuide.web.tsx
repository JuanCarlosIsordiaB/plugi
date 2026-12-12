import { Image } from 'expo-image';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useLanguage } from '../i18n/language';
import { guideSteps } from './guideSteps';
import './charging-guide.css';

const motionQuery = '(prefers-reduced-motion: reduce)';

function subscribeToMotion(onChange: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function getReduceMotion() {
  return window.matchMedia(motionQuery).matches;
}

function getServerReduceMotion() {
  return true;
}

export function ChargingGuide() {
  const { t } = useLanguage();
  const titleId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const nextButton = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const reduceMotion = useSyncExternalStore(subscribeToMotion, getReduceMotion, getServerReduceMotion);
  const current = guideSteps[step];
  const last = step === guideSteps.length - 1;

  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) {
      dialog.current.showModal();
      closeButton.current?.focus();
    }
  }, [open]);

  function goToStep(index: number) {
    if (index === 0) nextButton.current?.focus();
    setStep(index);
    body.current?.scrollTo({ top: 0 });
  }

  function closeGuide() {
    dialog.current?.close();
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="bp-guide-trigger"
        aria-label={t('Charging guide')}
        aria-haspopup="dialog"
        onClick={() => {
          setStep(0);
          setOpen(true);
        }}
      >
        <span aria-hidden="true">?</span>
      </button>
      <dialog
        ref={dialog}
        className="bp-guide-dialog"
        aria-labelledby={titleId}
        onCancel={event => {
          event.preventDefault();
          closeGuide();
        }}
        onClick={event => {
          if (event.target === event.currentTarget) closeGuide();
        }}
      >
        {open && (
          <div className="bp-guide-panel">
            <div className="bp-guide-header">
              <h2 id={titleId}>{t('Charging guide')}</h2>
              <button ref={closeButton} type="button" className="bp-guide-close" aria-label={t('Close')} onClick={closeGuide}>
                <span aria-hidden="true">×</span>
              </button>
            </div>
            <div ref={body} className="bp-guide-body">
              <div className="bp-guide-illustration">
                <Image
                  key={`${step}-${reduceMotion}`}
                  source={reduceMotion ? current.still : current.animation}
                  contentFit="contain"
                  style={{ width: '100%', height: '100%' }}
                  alt=""
                />
              </div>
              <div aria-live="polite" aria-atomic="true" className="bp-guide-copy">
                <p className="bp-guide-step">{t('Step {step} of {total}', { step: step + 1, total: guideSteps.length })}</p>
                <div className="bp-guide-progress" aria-hidden="true">
                  {guideSteps.map(({ title }, index) => <span key={title} data-filled={index <= step} />)}
                </div>
                <h3>{t(current.title)}</h3>
                <p>{t(current.webDescription ?? current.description)}</p>
                {current.tip && <p className="bp-guide-tip">{t(current.tip)}</p>}
              </div>
            </div>
            <div className="bp-guide-actions">
              <button type="button" className="bp-guide-back" disabled={step === 0} onClick={() => goToStep(step - 1)}>
                {t('Previous')}
              </button>
              <button ref={nextButton} type="button" className="bp-guide-next" onClick={() => last ? closeGuide() : goToStep(step + 1)}>
                {t(last ? 'Done' : 'Next')}
                <span aria-hidden="true">{last ? '✓' : '→'}</span>
              </button>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
