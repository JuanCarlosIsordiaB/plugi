import styles from "@/components/account/account.module.css";
import { SheetPage } from "@/components/ui/SheetPage";
import { Copy, PageTitle } from "@/lib/i18n/LanguageProvider";

// PLACEHOLDER: replace with the reviewed privacy policy before release.
export default function Page() {
  return (
    <>
      <PageTitle text="Privacy" />
      <SheetPage title="Privacy" leading={{ kind: "back", href: "/account/profile", label: "Profile" }}>
        <div className={styles.list}>
          <p className={styles.placeholderNote} role="note"><Copy text="Placeholder privacy policy. Replace with the reviewed policy before release." /></p>
          <div className={styles.prose}>
            <h2><Copy text="Station and charger photos" /></h2>
            <p><Copy text="Photos are re-encoded on your device before upload, which removes location and camera metadata. Published photos are public and never show your name." /></p>
            <h2><Copy text="Camera" /></h2>
            <p><Copy text="The camera is used only while the photo screen is open, and only after you allow access." /></p>
            <h2><Copy text="Complaints" /></h2>
            <p><Copy text="When you send a complaint, Plugi stores its text, category, and the station, if you include one, linked to your account." /></p>
            <p><Copy text="Plugi administrators can see your name, email, and account activity to run the service and handle complaints. Complaints are deleted with your account." /></p>
            <h2><Copy text="Account deletion" /></h2>
            <p><Copy text="You can delete your account at any time from Profile and security. Charger status reports stay on the map without your name." /></p>
            <p><Copy text="Contact: support@plugi.example — replace before release" /></p>
          </div>
        </div>
      </SheetPage>
    </>
  );
}
