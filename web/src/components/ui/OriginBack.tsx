"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import styles from "./ui.module.css";

export interface BackTarget {
  href: string;
  label: string;
}

function BackLink({ href, label }: BackTarget) {
  return (
    <Link href={href} className={styles.textButton} style={{ paddingLeft: 4 }}>
      <ChevronLeft size={22} strokeWidth={2.4} aria-hidden />
      <span>{label}</span>
    </Link>
  );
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
