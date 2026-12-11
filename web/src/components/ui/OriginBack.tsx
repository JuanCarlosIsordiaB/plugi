"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import type { CopyKey } from "@/lib/i18n/messages";
import { BackButton } from "./SheetPage";

export interface BackTarget {
  href: string;
  label: CopyKey;
}

function BackLink({ href, label }: BackTarget) {
  return <BackButton href={href} label={label} />;
}

function Resolved({ fallback, origins }: { fallback: BackTarget; origins: Record<string, BackTarget> }) {
  const from = useSearchParams().get("from");
  const target = from && Object.hasOwn(origins, from) ? origins[from] : fallback;
  return <BackLink {...target} />;
}

/** Back link that returns to the screen named by ?from= (only known origins), or to the fallback. */
export function OriginBack({ fallback, origins }: { fallback: BackTarget; origins: Record<string, BackTarget> }) {
  return (
    <Suspense fallback={<BackLink {...fallback} />}>
      <Resolved fallback={fallback} origins={origins} />
    </Suspense>
  );
}
