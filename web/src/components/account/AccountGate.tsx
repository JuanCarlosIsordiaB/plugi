"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ErrorBox, Progress, TextButton } from "@/components/ui/controls";
import { useSession } from "@/lib/session";

/** Web counterpart of AccountAccess (PrivateVehicle.swift): signed-out visitors go to sign in and come back. */
export function AccountGate({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const { status, error, refresh } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const redirect = status === "signedOut" && !error;

  useEffect(() => {
    if (redirect) router.replace("/login?next=" + encodeURIComponent(pathname));
  }, [redirect, pathname, router]);

  if (status === "signedIn") return <>{children}</>;
  if (status === "signedOut" && error) {
    return (
      <div style={{ maxWidth: 460, margin: "0 auto", padding: "28px 20px", display: "flex", flexDirection: "column", gap: 8 }}>
        <ErrorBox>{error}</ErrorBox>
        <TextButton onClick={() => void refresh()}>{t("Retry")}</TextButton>
      </div>
    );
  }
  return <Progress label={redirect ? "Opening sign in…" : "Checking your account…"} />;
}
