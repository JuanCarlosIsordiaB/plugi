import type { Metadata } from "next";
import { AccountGate } from "@/components/account/AccountGate";
import { AccountHome } from "@/components/account/AccountHome";
import { SheetPage } from "@/components/ui/SheetPage";

export const metadata: Metadata = { title: "Account" };

export default function Page() {
  return (
    <SheetPage title="Account" leading={{ kind: "close" }}>
      <AccountGate>
        <AccountHome />
      </AccountGate>
    </SheetPage>
  );
}
