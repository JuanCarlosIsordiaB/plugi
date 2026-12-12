import { AdminPage } from "@/components/admin/AdminShell";
import { AdminStations } from "@/components/admin/AdminStations";
import { PageTitle } from "@/lib/i18n/LanguageProvider";

export default function Page() {
  return (
    <>
      <PageTitle text="Stations" />
      <AdminPage title="Stations">
        <AdminStations />
      </AdminPage>
    </>
  );
}
