import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountGate } from "@/components/account/AccountGate";
import { Progress } from "@/components/ui/controls";
import { SheetPage } from "@/components/ui/SheetPage";
import { VehicleEditorScreen } from "@/components/vehicles/VehicleEditor";

export const metadata: Metadata = { title: "Your EV" };

export default function Page() {
  return (
    <SheetPage title="Your EV" leading={{ kind: "back", href: "/vehicles", label: "My vehicles" }}>
      <AccountGate>
        <Suspense fallback={<Progress label="Loading…" />}>
          <VehicleEditorScreen />
        </Suspense>
      </AccountGate>
    </SheetPage>
  );
}
