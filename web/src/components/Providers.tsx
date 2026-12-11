"use client";

import type { ReactNode } from "react";
import { LanguageProvider } from "@/lib/i18n/LanguageProvider";
import { FavoritesProvider } from "@/lib/favorites";
import { SessionProvider } from "@/lib/session";

export function Providers({ children }: { children: ReactNode }) {
  return (
    <LanguageProvider>
      <SessionProvider>
        <FavoritesProvider>{children}</FavoritesProvider>
      </SessionProvider>
    </LanguageProvider>
  );
}
