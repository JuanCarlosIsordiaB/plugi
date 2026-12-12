import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { SheetPage } from "@/components/ui/SheetPage";
import { Vehicles } from "@/components/vehicles/Vehicles";

export default function Page() {
  return (
    <>
      <PageTitle text="My vehicles" />
      <SheetPage title="My vehicles" subtitle="Save your EV privately or register a vehicle for charging messages." leading={{ kind: "back", href: "/account", label: "Account" }}>
        <AccountGate>
          <Vehicles />
        </AccountGate>
      </SheetPage>
    </>
  );
}
