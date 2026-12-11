import type { Metadata } from "next";
import { AccountGate } from "@/components/account/AccountGate";
import { EditProfile } from "@/components/account/EditProfile";
import { SheetPage } from "@/components/ui/SheetPage";

export const metadata: Metadata = { title: "Edit profile" };

export default function Page() {
  return (
    <SheetPage title="Edit profile" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
      <AccountGate>
        <EditProfile />
      </AccountGate>
    </SheetPage>
  );
}
