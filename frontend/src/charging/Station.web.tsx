import { connectorLabel } from '../i18n/connectorLabels';
import { errorMessage, useLanguage } from '../i18n/language';
import { router, useLocalSearchParams } from 'expo-router';
import { type Ref, useEffect, useRef, useState } from 'react';
import { ApiError, type Charger, type ReportStatus, type Station, type StationDetail, defaultReportDuration, isReportStatus, maxReportDuration, parseReportDuration, reportStatuses, statusLabels, submitReport, useSignedIn } from './api';
import MapPanel, { type Pin } from './MapPanel.web';
import { RemainingTime, type StationStatusClock, useStationStatusResource } from './stationStatus.web';
import { AppLink, Age, AvailableCount, Brand, Feedback, Icon, Nav, useResource } from './ui.web';

let submittedAtStation: string | undefined;
const detailLink = (id: string) => ({ pathname: '/stations/[id]' as const, params: { id } });
const durationPresets = [15, defaultReportDuration, 60, 120];
const invalidDuration = Symbol('invalid duration');

function useStationDetail(id: string | undefined) {
  return useStationStatusResource<StationDetail>(id ? '/stations/' + encodeURIComponent(id) : null);
}

function StationChargers({ station, clock, showMapPins = false }: {
  station: StationDetail; clock?: StationStatusClock; showMapPins?: boolean;
}) {
  const { language, t } = useLanguage();
  const catalog = useResource<{ id: string; label: string }[]>('/connector-types');
  const SectionHeading = showMapPins ? 'h2' : 'h3';
  const ChargerHeading = showMapPins ? 'h3' : 'h4';
  return <>
    <div className="bp-section-title"><SectionHeading>{t("Chargers")}</SectionHeading><AvailableCount count={station.counts.available} /></div>
    {station.chargers.length === 0 && <p>{t("No chargers listed.")}</p>}
    <ul className="bp-chargers">{station.chargers.map((item, index) => <li className="bp-charger" key={item.id}>
      <div><div className="bp-charger-title">
        {showMapPins && item.latitude !== null && item.longitude !== null && <span className="bp-pin-number"
          aria-label={t('Map pin {number}', { number: index + 1 })}>{String(index + 1).padStart(2, '0')}</span>}
        <ChargerHeading>{item.label}</ChargerHeading></div>
        <p>{item.connectorTypes.map(type => {
          const label = catalog.data?.find(entry => entry.id === type)?.label ?? type.toUpperCase();
          return connectorLabel(language, type, label);
        }).join(' · ')}</p>
        <span className={'bp-availability ' + item.status}>{item.availableByTimer ? t("Available · estimate ended") : t(statusLabels[item.status])}</span>
        {item.status === 'occupied' && item.occupiedUntil && clock && <RemainingTime until={item.occupiedUntil} clock={clock} />}
        {item.latestReportAt && <p className="bp-charger-age">{t("Reported")}<Age at={item.latestReportAt} /></p>}
      </div>
      <AppLink href={{ pathname: '/stations/[id]/report', params: { id: station.id, charger: item.id } }} className="bp-secondary"
        aria-label={t('Report status for {charger}', { charger: item.label })}>{t("Report")}</AppLink>
    </li>)}</ul>
    {catalog.error && <Feedback error={t("Connector names could not load.")} retry={catalog.retry} loading="" />}
  </>;
}

export function StationSheetDetail({ summary, headingRef, onBack }: {
  summary: Station;
  headingRef: Ref<HTMLHeadingElement>;
  onBack: () => void;
}) {
  const { t } = useLanguage();
  const detail = useStationDetail(summary.id);
  const station = detail.data;
  return <>
    <div className="bp-sheet-station-toolbar">
      <button className="bp-text bp-back-to-results" type="button" onClick={onBack}><Icon name="back" />{t("Back to station list")}</button>
    </div>
    <header className="bp-sheet-station-heading">
      <h2 ref={headingRef} tabIndex={-1}>{station?.name ?? summary.name}</h2>
      <p className="bp-muted">{station?.address ?? summary.address}</p>
    </header>
    {station ? <StationChargers station={station} clock={detail.clock} /> : <Feedback error={detail.error} retry={detail.retry} loading={t("Loading station…")} />}
    {station && detail.error && <Feedback error={detail.error} retry={detail.retry} loading="" />}
    <AppLink href={detailLink(summary.id)} className="bp-text bp-return">{t("Open station page")}</AppLink>
  </>;
}

export default function StationScreen({ reporting = false }: { reporting?: boolean }) {
  const { t } = useLanguage();
  const { id, charger, status, durationMinutes } = useLocalSearchParams<{
    id: string; charger?: string; status?: string; durationMinutes?: string;
  }>();
  const detail = useStationDetail(id);
  const station = detail.data;
  const [confirmed] = useState(() => !reporting && typeof id === 'string' && submittedAtStation === id);
  useEffect(() => { if (confirmed) submittedAtStation = undefined; }, [confirmed]);
  const selected = station?.chargers.find(item => item.id === charger);
  const pins: Pin[] = station?.chargers.flatMap((item, index) =>
    item.latitude !== null && item.longitude !== null ? [{
      id: item.id, name: item.label, latitude: item.latitude, longitude: item.longitude, number: index + 1, status: item.status,
    }] : []) ?? [];
  const back = reporting ? detailLink(id) : '/' as const;
  return <main className={'bp-shell bp-detail' + (reporting ? ' bp-report' : '')}>
    <header className="bp-header"><Brand /><Nav /></header>
    <div className="bp-detail-grid">
      <header className="bp-station-title"><div className="bp-title-row">
        <AppLink href={back} className="bp-square" aria-label={reporting ? t("Back to station") : t("Back to map")}><Icon name="back" /></AppLink>
        <h1>{station?.name ?? t("Station")}</h1>
      </div>{station && <p>{reporting ? t("Community reports") : station.address}</p>}</header>
      {station && <MapPanel key={station.id} camera={{
        center: [station.latitude, station.longitude], zoom: 17,
      }} pins={pins.length ? pins : [station]} selected={charger} />}
      <section className="bp-sheet bp-detail-sheet">
        {confirmed && <p className="bp-success" role="status">{t("Report submitted.")}</p>}
        {station && detail.error && <Feedback error={detail.error} retry={detail.retry} loading="" />}
        {!station ? <Feedback error={detail.error} retry={detail.retry} loading={t("Loading station…")} /> :
          reporting ? selected ? <ReportForm key={selected.id} id={id} charger={selected} status={status} initialDuration={durationMinutes} /> :
          <p role="alert">{t("This charger is unavailable.")}<AppLink href={detailLink(id)}>{t("Back to station")}</AppLink></p> :
          <>
            <StationChargers station={station} clock={detail.clock} showMapPins />
            <AppLink href="/" className="bp-text bp-return">{t("Back to map")}</AppLink>
          </>}
      </section>
    </div>
  </main>;
}

function ReportForm({ id, charger, status, initialDuration }: { id: string; charger: Charger; status?: string; initialDuration?: string }) {
  const { t } = useLanguage();
  const [choice, setChoice] = useState<ReportStatus>(isReportStatus(status) ? status : 'available');
  const [durationMinutes, setDurationMinutes] = useState(() => String(parseReportDuration(initialDuration) ?? defaultReportDuration));
  const signedIn = useSignedIn();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const busy = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  function login(duration: number | undefined) {
    router.replace({ pathname: '/login', params: {
      station: id, charger: charger.id, status: choice,
      ...(duration === undefined ? {} : { durationMinutes: String(duration) }),
    } });
  }
  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (busy.current) return;
    const duration = choice === 'occupied' ? parseReportDuration(durationMinutes) : undefined;
    if (choice === 'occupied' && duration === undefined) {
      setError(invalidDuration);
      return;
    }
    if (!signedIn) { login(duration); return; }
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      await submitReport(id, charger.id, choice, duration);
      if (mounted.current) {
        submittedAtStation = id;
        router.replace(detailLink(id));
      }
    } catch (cause) {
      if (!mounted.current) return;
      if (cause instanceof ApiError && cause.status === 401) login(duration);
      else setError(cause);
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return <form onSubmit={send} className="bp-form bp-report-form">
    <div className="bp-section-title"><h2>{t("Report status")}</h2><AppLink href={detailLink(id)} className="bp-square" aria-label={t("Close report")}><Icon name="close" /></AppLink></div>
    <fieldset disabled={pending}><legend>{t('What is the status of {charger}?', { charger: charger.label })}</legend>
      {reportStatuses.map((value, index) => <label key={value} className={'bp-option' + (choice === value ? ' checked' : '')}>
        <span aria-hidden="true">{['✓', '◷', '−'][index]}</span>{t(statusLabels[value])}
        <input type="radio" name="status" value={value} checked={choice === value} onChange={() => setChoice(value)} />
      </label>)}
    </fieldset>
    {choice === 'occupied' && <fieldset className="bp-report-duration" disabled={pending}>
      <legend>{t("Estimated time remaining")}</legend>
      <div className="bp-duration-presets">{durationPresets.map(minutes => <button key={minutes} type="button" className="bp-secondary"
        aria-pressed={parseReportDuration(durationMinutes) === minutes} onClick={() => {
          setDurationMinutes(String(minutes));
          setError(null);
        }}>{minutes} min</button>)}</div>
      <label>{t("Minutes")}<input name="durationMinutes" type="number" inputMode="numeric" min={1} max={maxReportDuration}
        required value={durationMinutes} onChange={event => {
          setDurationMinutes(event.target.value);
          setError(null);
        }} /></label>
    </fieldset>}
    {error != null && <p role="alert" className="bp-error">{error === invalidDuration
      ? t('Enter a whole number of minutes from 1 to {max}.', { max: maxReportDuration }) : errorMessage(t, error)}</p>}
    <button type="submit" className="bp-primary" disabled={pending}>{pending ? t("Submitting…") : t("Submit report")}</button>
    <AppLink href={detailLink(id)} className="bp-text bp-return">{t("Cancel")}</AppLink>
  </form>;
}
