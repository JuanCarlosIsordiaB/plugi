import { AdminPage } from "@/components/admin/AdminShell";
import { Complaints } from "@/components/admin/Complaints";
import { PageTitle } from "@/lib/i18n/LanguageProvider";

export default function Page() {
  return (
    <>
      <PageTitle text="Complaints" />
      <AdminPage title="Complaints">
        <Complaints />
      </AdminPage>
    </>
  );
}
