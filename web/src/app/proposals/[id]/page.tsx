import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { Suspense } from "react";
import { AccountGate } from "@/components/account/AccountGate";
import { ProposalDetail } from "@/components/proposals/Proposals";
import { Progress } from "@/components/ui/controls";
import { SheetPage } from "@/components/ui/SheetPage";

export default function Page() {
  return (
    <>
      <PageTitle text="Proposal details" />
      <SheetPage title="Proposal details" leading={{ kind: "back", href: "/proposals", label: "Proposals" }}>
        <Suspense fallback={<Progress label="Checking your account…" />}>
          <AccountGate>
            <ProposalDetail />
          </AccountGate>
        </Suspense>
      </SheetPage>
    </>
  );
}
