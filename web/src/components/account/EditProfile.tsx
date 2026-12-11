"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AccountField, Group, GroupButton, GroupRow } from "@/components/ui/Group";
import { PrimaryButton, Progress } from "@/components/ui/controls";
import { api, errorMessage } from "@/lib/client";
import type { AccountProfile } from "@/lib/session";
import { useSession } from "@/lib/session";
import { useProfile } from "./useProfile";
import styles from "./account.module.css";

const FIELDS = [
  { key: "name", label: "Name", autoComplete: "given-name" },
  { key: "lastName", label: "Last name", autoComplete: "family-name" },
  { key: "avatar", label: "Avatar URL", autoComplete: "url" },
  { key: "country", label: "Country", autoComplete: "country-name" },
  { key: "language", label: "Language", autoComplete: "language" },
] as const;

type FieldKey = (typeof FIELDS)[number]["key"];
type Values = Record<FieldKey, string>;

function valuesOf(profile: AccountProfile): Values {
  return {
    name: profile.name,
    lastName: profile.lastName ?? "",
    avatar: profile.avatar ?? "",
    country: profile.country ?? "",
    language: profile.language ?? "",
  };
}

/** Port of EditProfileView: sends only changed, trimmed fields with PUT /account/profile. */
export function EditProfile() {
  const { profile, error, reload } = useProfile();
  if (profile) return <EditProfileForm key={profile.id} original={valuesOf(profile)} />;
  if (error) {
    return (
      <div className={styles.list}>
        <Group>
          <GroupRow><span className={styles.rowError} role="alert">{error}</span></GroupRow>
          <GroupButton onClick={reload}>Retry</GroupButton>
        </Group>
      </div>
    );
  }
  return <Progress label="Loading profile…" />;
}

function EditProfileForm({ original }: { original: Values }) {
  const router = useRouter();
  const { refresh } = useSession();
  const [draft, setDraft] = useState<Values>(original);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changes: Partial<Values> = {};
  for (const { key } of FIELDS) {
    const value = draft[key].trim();
    if (value !== original[key]) changes[key] = value;
  }
  const changed = Object.keys(changes).length > 0;
  const blank = Object.values(changes).some((value) => value === "");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!changed || blank || pending) return;
    setPending(true);
    setError(null);
    try {
      await api<AccountProfile>("account/profile", { method: "PUT", body: changes });
      void refresh();
      router.push("/account/profile");
    } catch (reason) {
      setError(errorMessage(reason));
      setPending(false);
    }
  }

  return (
    <form className={styles.list} onSubmit={submit} noValidate>
      <Group footer={blank ? "Each changed field needs a value." : undefined}>
        {FIELDS.map(({ key, label, autoComplete }) => (
          <AccountField key={key} label={label} htmlFor={"profile-" + key}>
            <input
              id={"profile-" + key}
              className={styles.rowInput}
              type={key === "avatar" ? "url" : "text"}
              inputMode={key === "avatar" ? "url" : undefined}
              autoCapitalize={key === "avatar" ? "none" : "words"}
              autoCorrect={key === "avatar" ? "off" : undefined}
              autoComplete={autoComplete}
              placeholder={label}
              maxLength={key === "avatar" ? 2048 : 128}
              value={draft[key]}
              disabled={pending}
              onChange={(event) => setDraft((previous) => ({ ...previous, [key]: event.target.value }))}
            />
          </AccountField>
        ))}
      </Group>
      {error && <p className={styles.rowError} role="alert">{error}</p>}
      <PrimaryButton type="submit" disabled={!changed || blank} pending={pending} pendingLabel="Saving…">Save profile</PrimaryButton>
    </form>
  );
}
