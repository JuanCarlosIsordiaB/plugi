import { useId, useRef } from 'react';
import { languageOptions, useLanguage } from './language';

export default function SettingsButton() {
  const { language, t, changeLanguage } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const title = useId();
  const optionsName = useId();
  return (
    <>
      <button
        ref={button}
        type="button"
        className="bp-text bp-settings-button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        {t('Settings')}
      </button>
      <dialog ref={dialog} className="bp-settings-dialog" aria-labelledby={title}
        onClose={() => button.current?.focus()}>
        <div className="bp-settings-heading">
          <h2 id={title}>{t('Settings')}</h2>
          <button type="button" className="bp-square" aria-label={t('Close settings')} onClick={() => dialog.current?.close()}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <fieldset>
          <legend>{t('Language')}</legend>
          {languageOptions.map(({ value, name, locale }) => (
            <label key={value} lang={locale}>
              <input type="radio" name={optionsName} checked={language === value} onChange={() => changeLanguage(value)} />
              {name}
            </label>
          ))}
        </fieldset>
      </dialog>
    </>
  );
}
