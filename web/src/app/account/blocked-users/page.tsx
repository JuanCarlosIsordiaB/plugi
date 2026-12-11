import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { BlockedUsers } from "@/components/account/BlockedUsers";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="Blocked users" />
      <SheetPage title="Blocked users" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
        <AccountGate>
          <BlockedUsers />
        </AccountGate>
      </SheetPage>
    </>
  );
}
