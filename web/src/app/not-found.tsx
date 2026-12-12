import { Copy, PageTitle } from "@/lib/i18n/LanguageProvider";
import { MapPin } from "lucide-react";
import Link from "next/link";
import { SheetPage } from "@/components/ui/SheetPage";
import styles from "@/components/ui/ui.module.css";

export default function NotFound() {
  return (
    <SheetPage title="" leading={{ kind: "close" }}>
      <PageTitle text="Page unavailable" />
      <div className={styles.formColumn} style={{ alignItems: "center", textAlign: "center", paddingTop: 48 }}>
        <MapPin size={34} color="var(--green)" aria-hidden />
        <h1 style={{ font: "var(--title2)" }}><Copy text={"This page isn't available"} /></h1>
        <p style={{ font: "var(--subheadline)", color: "var(--muted)" }}><Copy text={"It may have moved, or it is not part of the web app yet."} /></p>
        <Link href="/" className={styles.primary} style={{ maxWidth: 260 }}><Copy text={"Back to the map"} /></Link>
      </div>
    </SheetPage>
  );
}
