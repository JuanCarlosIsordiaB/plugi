import type { Metadata } from "next";
import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { AdminPhotoReports } from "@/components/admin/PhotoModeration";
import { SheetPage } from "@/components/ui/SheetPage";

export const metadata: Metadata = { robots: { index: false } };

// Administrator access is enforced by the API; other accounts see a friendly 403 message.
export default function Page() {
  return (
    <>
      <PageTitle text="Photo reports" />
      <SheetPage title="Photo reports" leading={{ kind: "close" }}>
        <AccountGate>
          <AdminPhotoReports />
        </AccountGate>
      </SheetPage>
    </>
  );
}
