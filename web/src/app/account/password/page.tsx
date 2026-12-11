import type { Metadata } from "next";
import { AccountGate } from "@/components/account/AccountGate";
import { ChangePassword } from "@/components/account/ChangePassword";
import { SheetPage } from "@/components/ui/SheetPage";

export const metadata: Metadata = { title: "Change password" };

export default function Page() {
  return (
    <SheetPage title="Change password" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
      <AccountGate>
        <ChangePassword />
      </AccountGate>
    </SheetPage>
  );
}
