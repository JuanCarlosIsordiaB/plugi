import { connectorLabel } from '../i18n/connectorLabels';
import { errorMessage, type Message, useLanguage } from '../i18n/language';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { authenticated, jsonRequest } from '../charging/api';
import MapPanel, { type Camera, initialCamera, type Pin } from '../charging/MapPanel.web';
import { AppLink, Feedback, useResource } from '../charging/ui.web';
import { type ConnectorType, type Proposal, proposalsPath, type ProposedStation } from './api';
import ProposalPage, { proposalsHref } from './ProposalPage.web';

const maxChargers = 32;
const maxConnectorTypes = 16;
const textPattern = String.raw`(?=.*\S)[^\p{Cc}\p{Cs}]+`;
const textValue = (data: FormData, name: string) => String(data.get(name) ?? '').trim();
const emptyPins: Pin[] = [];

function ProposalLocation() {
  const { t } = useLanguage();
  const mapCamera = useRef<Camera>(initialCamera);
  const [mapReady, setMapReady] = useState(false);
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const point = latitude !== '' && longitude !== '' && Math.abs(Number(latitude)) <= 90 && Math.abs(Number(longitude)) <= 180;

  return <section className="bp-proposal-section" aria-labelledby="proposal-location-heading">
    <h2 id="proposal-location-heading">{t("Station location")}</h2>
    <p className="bp-muted">{t("Move the map so the crosshair lines up with the station, or enter the coordinates directly.")}</p>
    <div className="bp-proposal-map">
      <MapPanel camera={initialCamera} pins={emptyPins} onMove={camera => { mapCamera.current = camera; setMapReady(true); }} />
      {mapReady && <span className="bp-proposal-crosshair" aria-hidden="true">+</span>}
    </div>
    <div className="bp-proposal-map-actions">
      <button type="button" className="bp-secondary" disabled={!mapReady} onClick={() => {
        const [lat, lng] = mapCamera.current.center;
        const wrappedLongitude = ((lng + 180) % 360 + 360) % 360 - 180;
        setLatitude(lat.toFixed(6));
        setLongitude(wrappedLongitude.toFixed(6));
      }}>{t("Use map center")}</button>
      <span className="bp-muted" role="status">{point ? t('Selected location {latitude}, {longitude}', { latitude, longitude }) : ''}</span>
    </div>
    <div className="bp-proposal-coordinates">
      <label>{t("Latitude")}<input type="number" step="any" min={-90} max={90} required name="latitude"
        value={latitude} onChange={event => setLatitude(event.target.value)} /></label>
      <label>{t("Longitude")}<input type="number" step="any" min={-180} max={180} required name="longitude"
        value={longitude} onChange={event => setLongitude(event.target.value)} /></label>
    </div>
  </section>;
}

function ChargerFields({ id, index, catalog, error, onRemove, onChange }: {
  id: number;
  index: number;
  catalog: ConnectorType[];
  error?: string;
  onRemove?: () => void;
  onChange: () => void;
}) {
  const { language, t } = useLanguage();
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const locationRequired = !!latitude || !!longitude;

  return <section className="bp-proposal-charger" aria-labelledby={'charger-heading-' + id}>
    <div className="bp-card-top">
      <h3 id={'charger-heading-' + id}>{t('Charger {number}', { number: index + 1 })}</h3>
      {onRemove && <button type="button" className="bp-text" aria-label={t('Remove charger {number}', { number: index + 1 })}
        onClick={onRemove}>{t("Remove")}</button>}
    </div>
    <label>{t("Charger label")}<input name={'label-' + id} required maxLength={80} pattern={textPattern} /></label>
    <fieldset aria-describedby={error ? 'connector-error-' + id : undefined}>
      <legend>{t("Connector types")}</legend>
      <div className="bp-proposal-connector-grid">
        {catalog.map((connector, connectorIndex) => <label key={connector.id}>
          <input type="checkbox" name={'connectors-' + id} value={connector.id}
            id={connectorIndex === 0 ? 'connector-first-' + id : undefined} onChange={onChange} />
          <span>{connectorLabel(language, connector.id, connector.label)}</span>
        </label>)}
      </div>
      {error && <p id={'connector-error-' + id} className="bp-error" role="alert">{error}</p>}
    </fieldset>
    <details onInvalidCapture={event => { event.currentTarget.open = true; }}>
      <summary>{t("Charger coordinates (optional)")}</summary>
      <div className="bp-proposal-coordinates">
        <label>{t("Charger latitude")}<input type="number" step="any" min={-90} max={90} required={locationRequired} name={'latitude-' + id}
          value={latitude} onChange={event => setLatitude(event.target.value)} /></label>
        <label>{t("Charger longitude")}<input type="number" step="any" min={-180} max={180} required={locationRequired} name={'longitude-' + id}
          value={longitude} onChange={event => setLongitude(event.target.value)} /></label>
      </div>
    </details>
  </section>;
}

function ProposalForm({ catalog }: { catalog: ConnectorType[] }) {
  const { t } = useLanguage();
  const nextChargerId = useRef(1);
  const flight = useRef<AbortController>(null);
  const confirmation = useRef<HTMLHeadingElement>(null);
  const [chargerIds, setChargerIds] = useState([0]);
  const [connectorError, setConnectorError] = useState<{ id: number; message: Message }>();
  const [proposal, setProposal] = useState<Proposal>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => () => flight.current?.abort(), []);
  useEffect(() => { if (proposal) confirmation.current?.focus(); }, [proposal]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (flight.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const chargers: ProposedStation['chargers'] = [];
    setError(null);
    for (const id of chargerIds) {
      const connectorTypes = data.getAll('connectors-' + id).map(String);
      if (connectorTypes.length < 1 || connectorTypes.length > maxConnectorTypes) {
        setConnectorError({ id, message: connectorTypes.length ? 'Choose up to 16 connector types.' : 'Choose at least one connector type.' });
        form.querySelector<HTMLInputElement>('#connector-first-' + id)?.focus();
        return;
      }
      const latitude = textValue(data, 'latitude-' + id);
      const longitude = textValue(data, 'longitude-' + id);
      chargers.push({ label: textValue(data, 'label-' + id), connectorTypes,
        latitude: latitude ? Number(latitude) : null, longitude: longitude ? Number(longitude) : null });
    }
    setConnectorError(undefined);
    const station: ProposedStation = {
      name: textValue(data, 'name'), address: textValue(data, 'address'),
      latitude: Number(data.get('latitude')), longitude: Number(data.get('longitude')), chargers,
    };
    const controller = new AbortController();
    flight.current = controller;
    setPending(true);
    try {
      const created = await authenticated<Proposal>(proposalsPath, { ...jsonRequest('POST', station), signal: controller.signal });
      if (!controller.signal.aborted) setProposal(created);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause);
    } finally {
      flight.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  if (proposal) return <div className="bp-empty">
    <h2 ref={confirmation} tabIndex={-1}>{t("Proposal submitted")}</h2>
    <p>{t('{station} is pending review. You can track its status in My proposals.', { station: proposal.station.name })}</p>
    <AppLink href={proposalsHref} className="bp-primary">{t("View my proposals")}</AppLink>
  </div>;

  return <form className="bp-form" onSubmit={submit}>
    <fieldset className="bp-proposal-fields" disabled={pending}>
      <section className="bp-proposal-section" aria-labelledby="proposal-details-heading">
        <h2 id="proposal-details-heading">{t("Station details")}</h2>
        <label>{t("Station name")}<input name="name" required maxLength={120} pattern={textPattern} /></label>
        <label>{t("Street address")}<input name="address" required maxLength={300} pattern={textPattern} /></label>
      </section>
      <ProposalLocation />
      <section className="bp-proposal-section" aria-labelledby="proposal-chargers-heading">
        <h2 id="proposal-chargers-heading">{t("Chargers")}</h2>
        {chargerIds.map((id, index) => <ChargerFields key={id} id={id} index={index} catalog={catalog}
          error={connectorError?.id === id ? t(connectorError.message) : undefined}
          onChange={() => { if (connectorError?.id === id) setConnectorError(undefined); }}
          onRemove={chargerIds.length > 1 ? () => {
            setChargerIds(ids => ids.filter(item => item !== id));
            if (connectorError?.id === id) setConnectorError(undefined);
          } : undefined} />)}
        {chargerIds.length < maxChargers && <button type="button" className="bp-secondary" onClick={() => {
          const id = nextChargerId.current++;
          setChargerIds(ids => [...ids, id]);
        }}>{t("Add charger")}</button>}
      </section>
    </fieldset>
    {error != null && <p className="bp-error" role="alert">{errorMessage(t, error)}</p>}
    <div className="bp-proposals-actions">
      <button type="submit" className="bp-primary" disabled={pending}>{pending ? t("Submitting…") : t("Submit proposal")}</button>
      <AppLink href={proposalsHref} className="bp-text">{t("Cancel")}</AppLink>
    </div>
  </form>;
}

function NewProposalForm() {
  const { t } = useLanguage();
  const { data, error, retry } = useResource<ConnectorType[]>('/connector-types');
  return data?.length ? <ProposalForm catalog={data} /> : <Feedback retry={retry} loading={t("Loading connector types…")}
    error={error ?? (data ? t("No connector types are currently available.") : undefined)} />;
}

export default function NewProposal() {
  const { t } = useLanguage();
  return <ProposalPage title={t("Propose a charging station")} newProposal><NewProposalForm /></ProposalPage>;
}
