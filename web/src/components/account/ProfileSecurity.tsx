"use client";

import { CircleUser, KeyRound, ShieldCheck, Smartphone, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Group, GroupButton, GroupLink, GroupRow } from "@/components/ui/Group";
import { Progress, TextButton } from "@/components/ui/controls";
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

  return (
    <div className={styles.list}>
      {profile ? (
        <>
          <Group>
            <div className={styles.profileCard}>
              <span className={styles.profileIcon} aria-hidden><CircleUser size={23} strokeWidth={2} /></span>
              <h2 className={styles.profileName}>{profile.name}</h2>
              <p className={styles.profileEmail}>{profile.email}</p>
            </div>
          </Group>
          <Group header="Settings">
            <GroupLink href="/account/profile/edit" icon={<User size={20} />}>Edit profile</GroupLink>
            {profile.canChangePassword !== false && (
              <GroupLink href="/account/password" icon={<KeyRound size={20} />}>Change password</GroupLink>
            )}
            <GroupLink href="/account/two-factor" icon={<ShieldCheck size={20} />}>Two-factor authentication</GroupLink>
            <GroupLink href="/account/sessions" icon={<Smartphone size={20} />}>Active sessions</GroupLink>
          </Group>
        </>
      ) : error ? (
        <Group>
          <GroupRow><span className={styles.rowError} role="alert">{error}</span></GroupRow>
          <GroupButton onClick={reload}>Retry</GroupButton>
        </Group>
      ) : (
        <Progress label="Loading profile…" />
      )}

      <Group>
        {signOutError && <GroupRow><span className={styles.rowError} role="alert">{signOutError}</span></GroupRow>}
        <GroupButton destructive onClick={() => void onSignOut()} disabled={signingOut}>
          {signingOut ? "Signing out…" : "Sign out"}
        </GroupButton>
      </Group>
      {signOutError && <TextButton onClick={() => router.replace("/")}>Back to map</TextButton>}
    </div>
  );
}
