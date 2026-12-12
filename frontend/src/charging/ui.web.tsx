import { errorMessage, useLanguage } from '../i18n/language';
import { type Href, Link } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Image } from 'react-native';
import mascot from '../../assets/mascot/mascot.png';
import { authenticated, request, useSessionVersion, useSignedIn } from './api';
import { ChargingGuide } from './ChargingGuide';

type AnchorProps = React.ComponentProps<'a'>;
function WebAnchor({ children, href, onClick, className, 'aria-label': label, 'aria-current': current, ref }: AnchorProps) {
  // Expo Router supplies both native and browser event handlers to an asChild link.
  return <a href={href} onClick={onClick} className={className} aria-label={label} aria-current={current} ref={ref}>{children}</a>;
}
export function AppLink({ href, ...props }: Omit<AnchorProps, 'href'> & { href: Href }) {
  return <Link asChild href={href}><WebAnchor {...props} /></Link>;
}

export function useResource<T>(path: string | null, requiresSession = false, { retainData = false } = {}) {
  const { t } = useLanguage();
  const sessionVersion = useSessionVersion();
  const version = requiresSession ? sessionVersion : 0;
  const activePath = requiresSession && !version ? null : path;
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    path: string; attempt: number; version: number; data?: T; failure?: { cause: unknown };
    receivedAt?: { monotonic: number; wall: number };
  }>();
  useEffect(() => {
    if (!activePath) return;
    const controller = new AbortController();
    const read = requiresSession ? authenticated<T> : request<T>;
    read(activePath, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({
        path: activePath, attempt, version, data,
        receivedAt: retainData ? { monotonic: performance.now(), wall: Date.now() } : undefined,
      });
    }).catch(error => {
      if (!controller.signal.aborted) setResult(previous => {
        const retained = retainData && previous?.path === activePath && previous.version === version ? previous : undefined;
        return { path: activePath, attempt, version, failure: { cause: error }, data: retained?.data, receivedAt: retained?.receivedAt };
      });
    });
    return () => controller.abort();
  }, [activePath, attempt, requiresSession, retainData, version]);
  const matching = result?.path === activePath && result.version === version ? result : undefined;
  const current = matching?.attempt === attempt ? matching : undefined;
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  const visible = retainData ? matching : current;
  return { data: visible?.data, receivedAt: visible?.receivedAt, error: current?.failure ? errorMessage(t, current.failure.cause) : undefined, retry, pending: Boolean(activePath && !current) };
}
export function Age({ at }: { at: string | null }) {
  const { locale, t } = useLanguage();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  if (!at) return <>{t("No reports yet")}</>;
  const reported = new Date(at);
  if (!Number.isFinite(reported.getTime())) return <>{t("Time unavailable")}</>;
  const minutes = Math.max(0, Math.floor((now - reported.getTime()) / 60000));
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  const age = days >= 7 ? reported.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' }) :
    days ? t(days === 1 ? '{count} day ago' : '{count} days ago', { count: days }) :
    hours ? t(hours === 1 ? '{count} hour ago' : '{count} hours ago', { count: hours }) :
    minutes ? t('{count} min ago', { count: minutes }) : t('just now');
  return <time dateTime={at} title={reported.toLocaleString(locale)}>{age}</time>;
}
export function Icon({ name }: { name: 'back' | 'map' | 'search' | 'user' | 'close' }) {
  return <img className="bp-icon" src={'/icons/' + name + '.svg'} alt="" />;
}
export function Brand() {
  return <AppLink href="/" className="bp-brand">
    <Image source={mascot} style={{ width: 34, height: 34 }} resizeMode="contain" aria-hidden />
    Plugi
  </AppLink>;
}
export function Nav({ account = false, messages = false }: {
  account?: boolean;
  messages?: boolean;
}) {
  const { t } = useLanguage();
  const signedIn = useSignedIn();
  return (
    <nav className="bp-nav" aria-label={t("Main navigation")}>
      <AppLink href="/" aria-current={!account && !messages ? 'page' : undefined}><Icon name="map" />{t("Map")}</AppLink>
      <AppLink href={signedIn ? '/messages' as Href : { pathname: '/login', params: { returnTo: '/messages' } }} aria-current={messages ? 'page' : undefined}>
        <svg className="bp-icon" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="#0a604d" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-6.5 4v-4A2 2 0 0 1 3 15.5v-9a2 2 0 0 1 2-2Z" />
        </svg>{t("Messages")}</AppLink>
      <ChargingGuide />
      <AppLink href="/login" aria-current={account ? 'page' : undefined}>
        <Icon name="user" />{t("Account")}
      </AppLink>
    </nav>
  );
}
export function Feedback({ error, retry, loading }: { error?: string; retry: () => void; loading: string }) {
  const { t } = useLanguage();
  return error ? <div className="bp-feedback" role="alert"><p>{error}</p><button className="bp-text" onClick={retry}>{t("Try again")}</button></div>
    : <p className="bp-muted" role="status">{loading}</p>;
}
export function AvailableCount({ count }: { count: number }) {
  const { t } = useLanguage();
  return <span className={'bp-badge ' + (count ? 'available' : 'unreported')}>{t(count === 1 ? '1 available' : '{count} available', { count })}</span>;
}
