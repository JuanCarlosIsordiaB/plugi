"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { SettingsDialog } from "@/components/ui/SettingsDialog";
import { SheetPage } from "@/components/ui/SheetPage";
import { safeReturnPath } from "@/lib/client";
import { AuthFlow, type EntryStep } from "./AuthFlow";

/** Auth screens presented like the iOS account sheet: Close returns to where the user came from. */
export function AuthScreen({ initial }: { initial: EntryStep }) {
  const searchParams = useSearchParams();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const raw = searchParams.get("next");
  const back = safeReturnPath(raw, "/");
  // Closing should not lead into a screen that requires the sign-in being abandoned.
  const closeHref = back.startsWith("/account") ? "/" : back;
  return (
    <SheetPage title="" leading={{ kind: "close", href: closeHref }}>
      <AuthFlow
        key={initial}
        initial={initial}
        onOpenSettings={initial === "signIn" ? () => setSettingsOpen(true) : undefined}
      />
      {initial === "signIn" && <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />}
    </SheetPage>
  );
}
