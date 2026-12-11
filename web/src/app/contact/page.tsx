import type { Metadata } from "next";
import { AccountGate } from "@/components/account/AccountGate";
import { DriverContact } from "@/components/contact/DriverContact";
import { OriginBack } from "@/components/ui/OriginBack";
import { SheetPage } from "@/components/ui/SheetPage";

export const metadata: Metadata = { title: "Contact a driver" };

export default function Page() {
  return (
    <SheetPage
      title="Contact a driver"
      subtitle="Ask a driver about charging using their plate or VIN."
      leading={{
        kind: "custom",
        node: <OriginBack fallback={{ href: "/account", label: "Account" }} origins={{ messages: { href: "/messages", label: "Messages" } }} />,
      }}
    >
      <AccountGate>
        <DriverContact />
      </AccountGate>
    </SheetPage>
  );
}
