import type { Metadata } from "next";
import { AccountGate } from "@/components/account/AccountGate";
import { TwoFactor } from "@/components/account/TwoFactor";
import { SheetPage } from "@/components/ui/SheetPage";

export const metadata: Metadata = { title: "Two-factor authentication" };

export default function Page() {
  return (
    <SheetPage title="Two-factor authentication" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
      <AccountGate>
        <TwoFactor />
      </AccountGate>
    </SheetPage>
  );
}
