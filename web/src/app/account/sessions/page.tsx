import type { Metadata } from "next";
import { AccountGate } from "@/components/account/AccountGate";
import { Sessions } from "@/components/account/Sessions";
import { SheetPage } from "@/components/ui/SheetPage";

export const metadata: Metadata = { title: "Active sessions" };

export default function Page() {
  return (
    <SheetPage title="Active sessions" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
      <AccountGate>
        <Sessions />
      </AccountGate>
    </SheetPage>
  );
}
