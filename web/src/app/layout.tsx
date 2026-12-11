import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { copy, DEFAULT_LANGUAGE } from "@/lib/i18n/messages";
import { Providers } from "@/components/Providers";
import "./globals.css";

export const metadata: Metadata = {
  description: copy(DEFAULT_LANGUAGE, "Find EV charging stations and live charger availability reported by drivers."),
  applicationName: "Plugi",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f8f7f2",
  colorScheme: "light",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang={DEFAULT_LANGUAGE}>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
