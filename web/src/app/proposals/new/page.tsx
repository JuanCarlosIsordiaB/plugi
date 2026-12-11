import type { Metadata } from "next";
import { AccountGate } from "@/components/account/AccountGate";
import { NewProposal } from "@/components/proposals/NewProposal";
import { OriginBack } from "@/components/ui/OriginBack";
import { SheetPage } from "@/components/ui/SheetPage";

export const metadata: Metadata = { title: "Propose a station" };

export default function Page() {
  return (
    <SheetPage
      title="Propose a station"
      leading={{ kind: "custom", node: <OriginBack fallback={{ href: "/proposals", label: "Proposals" }} origins={{ map: { href: "/", label: "Map" } }} /> }}
    >
      <AccountGate>
        <NewProposal />
      </AccountGate>
    </SheetPage>
  );
}
