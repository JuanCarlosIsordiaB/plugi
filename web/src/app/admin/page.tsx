import { AdminPage } from "@/components/admin/AdminShell";
import { Overview } from "@/components/admin/Overview";
import { PageTitle } from "@/lib/i18n/LanguageProvider";

export default function Page() {
  return (
    <>
      <PageTitle text="Administration" />
      <AdminPage title="Administration">
        <Overview />
      </AdminPage>
    </>
  );
}
