import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { DeleteAccount } from "@/components/account/DeleteAccount";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="Delete account" />
      <SheetPage title="Delete account" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
        <AccountGate>
          <DeleteAccount />
        </AccountGate>
      </SheetPage>
    </>
  );
}
