import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { ProfileSecurity } from "@/components/account/ProfileSecurity";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="Profile and security" />
      <SheetPage title="Profile and security" leading={{ kind: "back", href: "/account", label: "Account" }}>
        <AccountGate>
          <ProfileSecurity />
        </AccountGate>
      </SheetPage>
    </>
  );
}
