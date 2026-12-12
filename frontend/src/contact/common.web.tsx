import { errorMessage, useLanguage } from '../i18n/language';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useSessionVersion } from '../charging/api';
import { AppLink, Brand, Nav } from '../charging/ui.web';
import './styles.css';

export function ContactPage({ title, path, children, introduction }: {
  title: string; path: string; children: ReactNode; introduction: string;
}) {
  const { t } = useLanguage();
  const session = useSessionVersion();
  return <main className="bp-shell bp-account">
    <header className="bp-header"><Brand /><Nav account={path === '/vehicles'} messages={path !== '/vehicles'} /></header>
    <div className="bc-page">
      <h1>{title}</h1>
      {session ? <div key={session} className="bc-content">{children}</div> : <section className="bc-card">
        <p>{introduction}</p>
        <AppLink className="bp-primary" href={{ pathname: '/login', params: { returnTo: path } }}>{t("Sign in")}</AppLink>
      </section>}
    </div>
  </main>;
}

export function useAction() {
  const { t } = useLanguage();
  const flight = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => () => flight.current?.abort(), []);
  async function run<T>(operation: (signal: AbortSignal) => Promise<T>, complete: (result: T) => void) {
    if (flight.current) return;
    const controller = new AbortController();
    flight.current = controller;
    setPending(true);
    setError(null);
    try {
      const result = await operation(controller.signal);
      if (!controller.signal.aborted) complete(result);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause);
    } finally {
      flight.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }
  return { run, pending, error: error ? errorMessage(t, error) : undefined, clearError: () => setError(null) };
}

export function normalizeIdentifier(value: string) {
  return value.trim().toUpperCase().replace(/[ -]/g, '');
}

export const identifierFields = {
  plate: {
    label: 'License plate',
    pattern: String.raw`[ \-]*([a-zA-Z0-9][ \-]*){1,12}`,
    title: 'Use 1 to 12 letters or numbers. Spaces and hyphens are allowed.',
  },
  vin: {
    label: 'Vehicle identification number (VIN)',
    pattern: String.raw`[ \-]*([a-hj-npr-zA-HJ-NPR-Z0-9][ \-]*){17}`,
    title: 'Enter 17 VIN characters. I, O and Q are excluded.',
  },
} as const;

export function MessageField({ label, value, onChange }: { label: string; value: string; onChange: (next: string) => void }) {
  const { t } = useLanguage();
  return <label>{label}<input required name="message" value={value} maxLength={500} onChange={event => onChange(event.target.value)}
    pattern={String.raw`.*\S.*`} title={t("Enter a plain-text charging message.")} />
    <span className="bp-muted bc-hint">{t("Plain text, up to 500 characters. Leave out links.")}</span>
  </label>;
}
