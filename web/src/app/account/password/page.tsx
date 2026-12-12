import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { ChangePassword } from "@/components/account/ChangePassword";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="Change password" />
      <SheetPage title="Change password" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
        <AccountGate>
          <ChangePassword />
        </AccountGate>
      </SheetPage>
    </>
  );
}
