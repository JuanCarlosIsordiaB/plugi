import type { Metadata } from "next";
import { AccountGate } from "@/components/account/AccountGate";
import { SheetPage } from "@/components/ui/SheetPage";
import { Vehicles } from "@/components/vehicles/Vehicles";

export const metadata: Metadata = { title: "My vehicles" };

export default function Page() {
  return (
    <SheetPage title="My vehicles" subtitle="Save your EV privately or register a vehicle for charging messages." leading={{ kind: "back", href: "/account", label: "Account" }}>
      <AccountGate>
        <Vehicles />
      </AccountGate>
    </SheetPage>
  );
}
