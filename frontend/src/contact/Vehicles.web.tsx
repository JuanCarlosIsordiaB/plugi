import { type Message, type Translate, useLanguage } from '../i18n/language';
import { type FormEvent, useState } from 'react';
import { authenticated, jsonRequest } from '../charging/api';
import { Feedback, useResource } from '../charging/ui.web';
import { ContactPage, identifierFields, normalizeIdentifier, useAction } from './common.web';

// The API may return VIN-only or plate-only registrations.
interface Vehicle {
  id: string;
  vin: string | null;
  plate: string | null;
  plateCountry: string | null;
  plateRegion: string | null;
}

function vehicleTitle(t: Translate, vehicle: Vehicle): string {
  if (vehicle.plate) return [vehicle.plate, [vehicle.plateRegion, vehicle.plateCountry].filter(Boolean).join(', ')].filter(Boolean).join(' · ');
  return vehicle.vin ? t('VIN ending in {digits}', { digits: vehicle.vin.slice(-4) }) : t('Vehicle');
}

function Garage() {
  const { t } = useLanguage();
  const vehicles = useResource<{ vehicles: Vehicle[] }>('/vehicles', true);
  const add = useAction();
  const remove = useAction();
  const [removing, setRemoving] = useState('');
  const [notice, setNotice] = useState<Message | ''>('');

  function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      plate: normalizeIdentifier(String(data.get('plate') ?? '')),
      vin: normalizeIdentifier(String(data.get('vin') ?? '')),
    };
    setNotice('');
    void add.run(signal => authenticated<Vehicle>('/vehicles', { ...jsonRequest('POST', payload), signal }), () => {
      form.reset();
      setNotice('Vehicle added.');
      vehicles.retry();
    });
  }
  function removeVehicle(id: string) {
    setNotice('');
    void remove.run(signal => authenticated<void>('/vehicles/' + encodeURIComponent(id), { method: 'DELETE', signal }), () => {
      setRemoving('');
      setNotice('Vehicle removed.');
      vehicles.retry();
    });
  }
  return <>
    {notice && <p className="bp-success" role="status">{t(notice)}</p>}
    <section className="bc-card">
      <h2>{t("Registered vehicles")}</h2>
      {!vehicles.data ? <Feedback {...vehicles} loading={t("Loading your vehicles…")} /> :
        vehicles.data.vehicles.length === 0 ? <p className="bp-muted">{t("You haven’t registered a vehicle yet.")}</p> :
          <ul>{vehicles.data.vehicles.map(vehicle => <li className="bc-row" key={vehicle.id}>
            <strong>{vehicleTitle(t, vehicle)}</strong>
            {vehicle.plate && vehicle.vin && <p className="bp-muted">{t('VIN ending in {digits}', { digits: vehicle.vin.slice(-4) })}</p>}
            {removing === vehicle.id ? <>
              <p>{t("Remove this vehicle from your account? Drivers will lose the option to contact you through this registration.")}</p>
              {remove.error && <p className="bp-error" role="alert">{remove.error}</p>}
              <div className="bc-actions"><button className="bp-secondary" disabled={remove.pending} onClick={() => removeVehicle(vehicle.id)}>
                {remove.pending ? t("Removing…") : t("Confirm removal")}</button>
                <button className="bp-text" disabled={remove.pending} onClick={() => setRemoving('')}>{t("Cancel")}</button></div>
            </> : <div><button className="bp-text" disabled={remove.pending} onClick={() => {
              remove.clearError(); setRemoving(vehicle.id);
            }}>{t("Remove vehicle")}<span className="bp-screen-reader"> {vehicle.plate ?? vehicleTitle(t, vehicle)}</span></button></div>}
          </li>)}</ul>}
    </section>
    <form className="bp-form bc-card" onSubmit={register}>
      <h2>{t("Register a vehicle")}</h2>
      <p className="bp-muted">{t("Register a vehicle you own with a Mexican-issued plate. Other drivers can look up your vehicle by VIN or by plate when there’s a unique match. Ownership is self-declared.")}</p>
      <fieldset disabled={add.pending}>
        <legend className="bp-screen-reader">{t("Vehicle identifiers")}</legend>
        {(['plate', 'vin'] as const).map(name => {
          const field = identifierFields[name];
          return <label key={name}>{t(field.label)}<input name={name} required autoCapitalize="characters" autoComplete="off"
            spellCheck={false} maxLength={48} pattern={field.pattern} title={t(field.title)} /></label>;
        })}
      </fieldset>
      {add.error && <p className="bp-error" role="alert">{add.error}</p>}
      <button className="bp-primary" disabled={add.pending}>{add.pending ? t("Adding…") : t("Add vehicle")}</button>
    </form>
  </>;
}

export default function Vehicles() {
  const { t } = useLanguage();
  return <ContactPage title={t("My vehicles")} path="/vehicles" introduction={t("Sign in to register a vehicle or manage your registrations.")}><Garage /></ContactPage>;
}
