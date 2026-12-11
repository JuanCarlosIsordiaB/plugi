import { useLanguage } from '../i18n/language';
import { AppLink, Feedback, useResource } from '../charging/ui.web';
import { type Proposal, proposalsPath } from './api';
import ProposalPage from './ProposalPage.web';

const statusLabels = { pending: 'Pending review', approved: 'Approved', rejected: 'Rejected' } as const;
const statusStyles = { pending: 'occupied', approved: 'available', rejected: 'out_of_service' } as const;

function ProposalDate({ date }: { date: string }) {
  const { locale } = useLanguage();
  return <time dateTime={date}>{new Date(date).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })}</time>;
}

function MyProposals() {
  const { t } = useLanguage();
  const { data, error, retry } = useResource<Proposal[]>(proposalsPath, true);
  return <>
    <div className="bp-proposals-actions">
      <AppLink href="/proposals/new" className="bp-primary">{t("Propose a station")}</AppLink>
    </div>
    {!data && <Feedback error={error} retry={retry} loading={t("Loading your proposals…")} />}
    {data?.length === 0 && <div className="bp-empty" role="status">
      <h2>{t("No proposals yet")}</h2><p>{t("Propose a charging station you know about to help others find it.")}</p>
    </div>}
    {!!data?.length && <ul className="bp-station-list">
      {data.map(({ id, status, station, stationId, createdAt, reviewedAt }) => <li key={id}>
        <article className="bp-station-card bp-proposal-card">
          <div className="bp-card-top"><h2>{station.name}</h2><span className={'bp-badge ' + statusStyles[status]}>{t(statusLabels[status])}</span></div>
          <p className="bp-address">{station.address}</p>
          <p className="bp-muted">{t(station.chargers.length === 1 ? '{count} charger' : '{count} chargers', { count: station.chargers.length })}</p>
          <ul className="bp-proposal-dates">
            <li>{t("Submitted")}<ProposalDate date={createdAt} /></li>
            {reviewedAt && <li>{t("Reviewed")}<ProposalDate date={reviewedAt} /></li>}
          </ul>
          {status === 'approved' && stationId && <AppLink href={{ pathname: '/stations/[id]', params: { id: stationId } }}
            className="bp-secondary" aria-label={t('View published station {station}', { station: station.name })}>{t("View station")}</AppLink>}
        </article>
      </li>)}
    </ul>}
  </>;
}

export default function ProposalList() {
  const { t } = useLanguage();
  return <ProposalPage title={t("My proposals")}><MyProposals /></ProposalPage>;
}
