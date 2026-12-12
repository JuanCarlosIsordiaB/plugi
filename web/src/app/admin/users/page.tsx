import { AdminPage } from "@/components/admin/AdminShell";
import { AdminUsers } from "@/components/admin/AdminUsers";
import { PageTitle } from "@/lib/i18n/LanguageProvider";

export default function Page() {
  return (
    <>
      <PageTitle text="Users" />
      <AdminPage title="Users">
        <AdminUsers />
      </AdminPage>
    </>
  );
}
