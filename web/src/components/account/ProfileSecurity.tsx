"use client";

import { KeyRound, LogOut, ShieldCheck, Smartphone, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Group, GroupLink } from "@/components/ui/Group";
import { CapsuleButton, ErrorBox, Progress, TextButton } from "@/components/ui/controls";
import { errorMessage } from "@/lib/client";
import { useSession } from "@/lib/session";
import { useProfile } from "./useProfile";
import styles from "./account.module.css";

/** Port of SignedInAccount (AuthAccountView.swift). */
export function ProfileSecurity() {
  const router = useRouter();
  const { signOut } = useSession();
  const { profile, error, reload } = useProfile();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  async function onSignOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      await signOut();
      router.replace("/");
    } catch (reason) {
      setSignOutError(errorMessage(reason));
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
          <Group header="Settings">
            <GroupLink href="/account/profile/edit" icon={<User size={18} strokeWidth={2.2} />} description="Name, country, and language">Edit profile</GroupLink>
            {profile.canChangePassword !== false && (
              <GroupLink href="/account/password" icon={<KeyRound size={18} strokeWidth={2.2} />} description="Signs you out everywhere">Change password</GroupLink>
            )}
            <GroupLink
              href="/account/two-factor"
              icon={<ShieldCheck size={18} strokeWidth={2.2} />}
              accent={profile.twoFactorEnabled}
              value={profile.twoFactorEnabled ? "On" : "Off"}
            >
              Two-factor authentication
            </GroupLink>
            <GroupLink href="/account/sessions" icon={<Smartphone size={18} strokeWidth={2.2} />} description="Devices signed in to your account">Active sessions</GroupLink>
          </Group>
        </>
      ) : error ? (
        <div className={styles.stack}>
          <ErrorBox>{error}</ErrorBox>
          <CapsuleButton tone="tonal" onClick={reload}>Retry</CapsuleButton>
        </div>
      ) : (
        <Progress label="Loading profile…" />
      )}

      <div className={styles.stack}>
        {signOutError && <ErrorBox>{signOutError}</ErrorBox>}
        <CapsuleButton tone="danger" onClick={() => void onSignOut()} pending={signingOut} pendingLabel="Signing out…">
          <LogOut size={18} strokeWidth={2.2} aria-hidden />
          Sign out
        </CapsuleButton>
        {signOutError && <TextButton onClick={() => router.replace("/")}>Back to map</TextButton>}
      </div>
    </div>
  );
}
