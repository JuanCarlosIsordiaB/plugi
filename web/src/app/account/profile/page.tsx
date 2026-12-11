import type { Metadata } from "next";
import { AccountGate } from "@/components/account/AccountGate";
import { ProfileSecurity } from "@/components/account/ProfileSecurity";
import { SheetPage } from "@/components/ui/SheetPage";

export const metadata: Metadata = { title: "Profile and security" };

export default function Page() {
  return (
    <SheetPage title="Profile and security" leading={{ kind: "back", href: "/account", label: "Account" }}>
      <AccountGate>
        <ProfileSecurity />
      </AccountGate>
    </SheetPage>
  );
}
