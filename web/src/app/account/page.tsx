import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { AccountHome } from "@/components/account/AccountHome";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="Account" />
      <SheetPage title="Account" leading={{ kind: "close" }}>
        <AccountGate>
          <AccountHome />
        </AccountGate>
      </SheetPage>
    </>
  );
}
