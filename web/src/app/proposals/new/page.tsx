import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { AccountGate } from "@/components/account/AccountGate";
import { NewProposal } from "@/components/proposals/NewProposal";
import { OriginBack } from "@/components/ui/OriginBack";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="Propose a station" />
      <SheetPage
        title="Propose a station"
        leading={{ kind: "custom", node: <OriginBack fallback={{ href: "/proposals", label: "Proposals" }} origins={{ map: { href: "/", label: "Map" } }} /> }}
      >
        <AccountGate>
          <NewProposal />
        </AccountGate>
      </SheetPage>
    </>
  );
}
