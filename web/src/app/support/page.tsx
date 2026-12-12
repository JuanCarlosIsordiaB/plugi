import { Suspense } from "react";
import styles from "@/components/account/account.module.css";
import { ComplaintForm } from "@/components/support/ComplaintForm";
import { Progress } from "@/components/ui/controls";
import { SheetPage } from "@/components/ui/SheetPage";
import { Copy, PageTitle } from "@/lib/i18n/LanguageProvider";

// PLACEHOLDER: replace the contact address and content before release.
export default function Page() {
  return (
    <>
      <PageTitle text="Support" />
      <SheetPage title="Support" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
        <div className={styles.list}>
          <p className={styles.placeholderNote} role="note"><Copy text="Placeholder page. Replace this content before release." /></p>
          <div className={styles.prose}>
            <p><Copy text="Need help with Plugi, a charger listing, a photo, or your account? Write to us and include the station name when it applies." /></p>
            <p><Copy text="Contact: support@plugi.example — replace before release" /></p>
            <h2><Copy text="Report a photo" /></h2>
            <p><Copy text="Open the station's or charger's photos, choose More options, then Report photo. Our team reviews every report." /></p>
            <h2><Copy text="Delete your account" /></h2>
            <p><Copy text="Go to Account, Profile and security, then Delete account." /></p>
          </div>
          <Suspense fallback={<Progress label="Loading…" />}>
            <ComplaintForm />
          </Suspense>
        </div>
      </SheetPage>
    </>
  );
}
