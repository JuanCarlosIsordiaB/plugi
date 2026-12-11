import type { Metadata } from "next";
import { AccountGate } from "@/components/account/AccountGate";
import { Proposals } from "@/components/proposals/Proposals";
import { SheetPage } from "@/components/ui/SheetPage";

export const metadata: Metadata = { title: "My proposals" };

export default function Page() {
  return (
    <SheetPage title="My proposals" leading={{ kind: "back", href: "/account", label: "Account" }}>
      <AccountGate>
        <Proposals />
      </AccountGate>
    </SheetPage>
  );
}
