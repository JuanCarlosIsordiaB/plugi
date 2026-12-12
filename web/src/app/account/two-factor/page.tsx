import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { TwoFactor } from "@/components/account/TwoFactor";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="Two-factor authentication" />
      <SheetPage title="Two-factor authentication" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
        <AccountGate>
          <TwoFactor />
        </AccountGate>
      </SheetPage>
    </>
  );
}
