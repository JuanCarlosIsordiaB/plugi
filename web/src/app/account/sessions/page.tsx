import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { Sessions } from "@/components/account/Sessions";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="Active sessions" />
      <SheetPage title="Active sessions" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
        <AccountGate>
          <Sessions />
        </AccountGate>
      </SheetPage>
    </>
  );
}
