import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { Proposals } from "@/components/proposals/Proposals";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="My proposals" />
      <SheetPage title="My proposals" subtitle="Suggest charging stations and track their review." leading={{ kind: "back", href: "/account", label: "Account" }}>
        <AccountGate>
          <Proposals />
        </AccountGate>
      </SheetPage>
    </>
  );
}
