"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { CircleHelp, KeyRound, Lock, LogOut, ShieldCheck, Smartphone, Trash2, User, UserX } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Group, GroupLink } from "@/components/ui/Group";
import { CapsuleButton, ErrorBox, Progress, TextButton } from "@/components/ui/controls";
import { errorFeedback, type FeedbackMessage } from "@/lib/client";
import { useSession } from "@/lib/session";
import { useProfile } from "./useProfile";
import styles from "./account.module.css";

/** Port of SignedInAccount (AuthAccountView.swift). */
export function ProfileSecurity() {
  const { t } = useLanguage();
  const router = useRouter();
  const { signOut } = useSession();
  const { profile, error, reload } = useProfile();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<FeedbackMessage | null>(null);

  async function onSignOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
      router.replace("/");
    } catch (reason) {
      setSignOutError(errorFeedback(reason));
      setSigningOut(false);
    }
  }

  const initial = profile?.name.trim().charAt(0).toUpperCase();

  return (
    <div className={styles.list}>
      {profile ? (
        <>
          <div className={styles.summary}>
            <span className={styles.avatar} aria-hidden>{initial || <User size={22} strokeWidth={2.2} />}</span>
            <span className={styles.summaryText}>
              <h2 className={styles.summaryName}>{profile.name}</h2>
              <p className={styles.summaryEmail}>{profile.email}</p>
            </span>
          </div>
          <Group header={t("Settings")}>
            <GroupLink href="/account/profile/edit" icon={<User size={18} strokeWidth={2.2} />} description={t("Name, country, and language")}>{t("Edit profile")}</GroupLink>
            {profile.canChangePassword !== false && (
              <GroupLink href="/account/password" icon={<KeyRound size={18} strokeWidth={2.2} />} description={t("Signs you out everywhere")}>{t("Change password")}</GroupLink>
            )}
            <GroupLink
              href="/account/two-factor"
              icon={<ShieldCheck size={18} strokeWidth={2.2} />}
              accent={profile.twoFactorEnabled}
              value={profile.twoFactorEnabled ? t("On") : t("Off")}
            >
              {t("Two-factor authentication")}
            </GroupLink>
            <GroupLink href="/account/sessions" icon={<Smartphone size={18} strokeWidth={2.2} />} description={t("Devices signed in to your account")}>{t("Active sessions")}</GroupLink>
            <GroupLink href="/account/blocked-users" icon={<UserX size={18} strokeWidth={2.2} />} description={t("Photo authors you blocked")}>{t("Blocked users")}</GroupLink>
          </Group>
          <Group header={t("Help and privacy")}>
            <GroupLink href="/support" icon={<CircleHelp size={18} strokeWidth={2.2} />}>{t("Support")}</GroupLink>
            <GroupLink href="/privacy" icon={<Lock size={18} strokeWidth={2.2} />}>{t("Privacy")}</GroupLink>
          </Group>
          <Group footer={t("Permanently deletes your account and its data.")}>
            <GroupLink href="/account/delete" icon={<Trash2 size={18} strokeWidth={2.2} />}>{t("Delete account")}</GroupLink>
          </Group>
        </>
      ) : error ? (
        <div className={styles.stack}>
          <ErrorBox>{error}</ErrorBox>
          <CapsuleButton tone="tonal" onClick={reload}>{t("Retry")}</CapsuleButton>
        </div>
      ) : (
        <Progress label="Loading profile…" />
      )}

      <div className={styles.stack}>
        {signOutError && <ErrorBox>{signOutError}</ErrorBox>}
        <CapsuleButton tone="danger" onClick={() => void onSignOut()} pending={signingOut} pendingLabel="Signing out…">
          <LogOut size={18} strokeWidth={2.2} aria-hidden />
          {t("Sign out")}
        </CapsuleButton>
        {signOutError && <TextButton onClick={() => router.replace("/")}>{t("Back to map")}</TextButton>}
      </div>
    </div>
  );
}
