import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { EditProfile } from "@/components/account/EditProfile";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="Edit profile" />
      <SheetPage title="Edit profile" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
        <AccountGate>
          <EditProfile />
        </AccountGate>
      </SheetPage>
    </>
  );
}
