"use client";

import { MapPin } from "lucide-react";
import Link from "next/link";
import { EmptyState, uiStyles } from "@/components/ui/controls";
import { PageTitle, useLanguage } from "@/lib/i18n/LanguageProvider";
import { MexicoPageShell } from "./MexicoPageShell";

export function StateNotFound() {
  const { t } = useLanguage();
  return (
    <MexicoPageShell back={{ href: "/mexico", label: "All states" }}>
      <PageTitle text="We couldn't find that state" />
      <meta name="robots" content="noindex" />
      <h1 className="visually-hidden">{t("We couldn't find that state")}</h1>
      <EmptyState
        icon={<MapPin size={24} strokeWidth={2.2} />}
        title={t("We couldn't find that state")}
        message={t("Choose one from the map of Mexico to see its stations.")}
        action={<Link href="/mexico" className={uiStyles.primary}>{t("See all states")}</Link>}
      />
    </MexicoPageShell>
  );
}
