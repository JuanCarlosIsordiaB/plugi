import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { DriverContact } from "@/components/contact/DriverContact";
import { OriginBack } from "@/components/ui/OriginBack";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="Contact a driver" />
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
    </>
  );
}
