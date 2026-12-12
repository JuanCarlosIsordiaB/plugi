import { AppLink, Brand, Nav } from '../charging/ui.web';
import { useLanguage } from './language';

export default function NotFound() {
  const { t } = useLanguage();
  return (
    <main className="bp-shell bp-account">
      <header className="bp-header"><Brand /><Nav /></header>
      <section className="bp-account-card">
        <h1>{t('Page not found')}</h1>
        <AppLink href="/" className="bp-primary">{t('Back to map')}</AppLink>
      </section>
    </main>
  );
}
