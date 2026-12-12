import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { Suspense } from "react";
import { AccountGate } from "@/components/account/AccountGate";
import { Progress } from "@/components/ui/controls";
import { SheetPage } from "@/components/ui/SheetPage";
import { VehicleEditorScreen } from "@/components/vehicles/VehicleEditor";

export default function Page() {
  return (
    <>
      <PageTitle text="Your EV" />
      <SheetPage title="Your EV" leading={{ kind: "back", href: "/vehicles", label: "My vehicles" }}>
        <AccountGate>
          <Suspense fallback={<Progress label="Loading…" />}>
            <VehicleEditorScreen />
          </Suspense>
        </AccountGate>
      </SheetPage>
    </>
  );
}
