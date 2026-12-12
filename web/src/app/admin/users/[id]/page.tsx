import { AdminPage } from "@/components/admin/AdminShell";
import { AdminUser } from "@/components/admin/AdminUsers";
import { PageTitle } from "@/lib/i18n/LanguageProvider";

export default function Page() {
  return (
    <>
      <PageTitle text="User details" />
      <AdminPage title="User details" back={{ href: "/admin/users", label: "Users" }}>
        <AdminUser />
      </AdminPage>
    </>
  );
}
