import { AdminPage } from "@/components/admin/AdminShell";
import { AdminProposals } from "@/components/admin/AdminProposals";
import { PageTitle } from "@/lib/i18n/LanguageProvider";

export default function Page() {
  return (
    <>
      <PageTitle text="Station proposals" />
      <AdminPage title="Station proposals" subtitle="Approving a proposal publishes the station on the map.">
        <AdminProposals />
      </AdminPage>
    </>
  );
}
