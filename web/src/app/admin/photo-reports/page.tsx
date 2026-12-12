import { AdminPage } from "@/components/admin/AdminShell";
import { AdminPhotoReports } from "@/components/admin/PhotoModeration";
import { PageTitle } from "@/lib/i18n/LanguageProvider";

export default function Page() {
  return (
    <>
      <PageTitle text="Photo reports" />
      <AdminPage title="Photo reports">
        <AdminPhotoReports />
      </AdminPage>
    </>
  );
}
