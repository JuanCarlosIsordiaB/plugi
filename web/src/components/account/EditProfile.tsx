"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CapsuleButton, ErrorBox, FieldInput, PrimaryButton, Progress } from "@/components/ui/controls";
import { api, errorFeedback, type FeedbackMessage } from "@/lib/client";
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
  const { t } = useLanguage();
  const { profile, error, reload } = useProfile();
  if (profile) return <EditProfileForm key={profile.id} original={valuesOf(profile)} />;
  if (error) {
    return (
      <div className={styles.list}>
        <div className={styles.stack}>
          <ErrorBox>{error}</ErrorBox>
          <CapsuleButton tone="tonal" onClick={reload}>{t("Retry")}</CapsuleButton>
        </div>
      </div>
    );
  }
  return <Progress label="Loading profile…" />;
}

function EditProfileForm({ original }: { original: Values }) {
  const { t } = useLanguage();
  const router = useRouter();
  const { refresh } = useSession();
  const [draft, setDraft] = useState<Values>(original);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<FeedbackMessage | null>(null);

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
      setError(errorFeedback(reason));
      setPending(false);
    }
  }

  return (
    <form className={styles.list} onSubmit={submit} noValidate>
      <div className={styles.stack}>
        {FIELDS.map(({ key, label, autoComplete }) => (
          <FieldInput
            key={key}
            id={"profile-" + key}
            label={t(label)}
            type={key === "avatar" ? "url" : "text"}
            inputMode={key === "avatar" ? "url" : undefined}
            autoCapitalize={key === "avatar" ? "none" : "words"}
            autoCorrect={key === "avatar" ? "off" : undefined}
            autoComplete={autoComplete}
            placeholder={key === "avatar" ? "https://" : undefined}
            maxLength={key === "avatar" ? 2048 : 128}
            value={draft[key]}
            disabled={pending}
            onChange={(event) => setDraft((previous) => ({ ...previous, [key]: event.target.value }))}
          />
        ))}
        {blank && <p className={styles.hint} role="status">{t("Each changed field needs a value.")}</p>}
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <PrimaryButton type="submit" disabled={!changed || blank} pending={pending} pendingLabel="Saving…">{t("Save profile")}</PrimaryButton>
    </form>
  );
}
