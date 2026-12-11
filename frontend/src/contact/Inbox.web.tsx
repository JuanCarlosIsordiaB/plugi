import { useLanguage } from '../i18n/language';
import { AppLink, Feedback } from '../charging/ui.web';
import { ContactPage } from './common.web';
import { conversationsPath, PageButtons, Timestamp, useConversationPage } from './conversations.web';

interface Conversation { id: string; updatedAt: string }

function ConversationList() {
  const { t } = useLanguage();
  const page = useConversationPage<{ conversations: Conversation[] }>(conversationsPath);
  const items = page.data?.conversations;
  return <>
    <div className="bc-actions"><AppLink className="bp-primary" href="/contact">{t("Contact a driver")}</AppLink></div>
    <section className="bc-card">
      <div className="bc-heading"><h2>{t("Inbox")}</h2><button className="bp-secondary" disabled={!page.data && !page.error} onClick={page.refresh}>{t("Refresh")}</button></div>
      {!items ? <Feedback {...page} loading={t("Loading conversations…")} /> : items.length === 0 ?
        <p className="bp-muted">{page.isOlder ? t("No older conversations.") : t("No conversations yet. Incoming messages and replies to your requests will appear here.")}</p> :
        <ul>{items.map(item => <li className="bc-row" key={item.id}>
          <AppLink className="bc-summary" href={{ pathname: '/messages/[id]', params: { id: item.id } }}>
            <strong>{t("Charging conversation")}</strong><span>{t("Updated")}<Timestamp value={item.updatedAt} /></span>
          </AppLink>
        </li>)}</ul>}
      <PageButtons older={items?.length === 50 ? () => page.older(items[items.length - 1].id) : undefined}
        newer={page.isOlder ? page.newer : undefined} />
    </section>
  </>;
}

export default function Inbox() {
  const { t } = useLanguage();
  return <ContactPage title={t("Messages")} path="/messages" introduction={t("Sign in to read and reply to charging messages.")}><ConversationList /></ContactPage>;
}
