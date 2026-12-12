import { AdminPage } from "@/components/admin/AdminShell";
import { AdminPhotos } from "@/components/admin/PhotoModeration";
import { PageTitle } from "@/lib/i18n/LanguageProvider";

export default function Page() {
  return (
    <>
      <PageTitle text="Photo moderation" />
      <AdminPage title="Photo moderation">
        <AdminPhotos />
      </AdminPage>
    </>
  );
}
