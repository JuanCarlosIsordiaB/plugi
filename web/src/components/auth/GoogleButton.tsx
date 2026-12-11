"use client";

import { useLanguage } from "@/lib/i18n/LanguageProvider";
import { useEffect, useRef, useState } from "react";
import styles from "./auth.module.css";

interface CredentialResponse {
  credential?: string;
}

interface GoogleIdentity {
  accounts: {
    id: {
      initialize(options: {
        client_id: string;
        callback: (response: CredentialResponse) => void;
        ux_mode?: "popup" | "redirect";
        auto_select?: boolean;
        cancel_on_tap_outside?: boolean;
        use_fedcm_for_button?: boolean;
      }): void;
      renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
      cancel(): void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

const SCRIPT_URL = "https://accounts.google.com/gsi/client";
let scriptPromise: Promise<GoogleIdentity> | undefined;

function loadGoogleIdentity(): Promise<GoogleIdentity> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  scriptPromise ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => (window.google ? resolve(window.google) : reject(new Error("Google Identity Services did not load.")));
    script.onerror = () => {
      scriptPromise = undefined;
      reject(new Error("Google Identity Services did not load."));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

interface GoogleButtonProps {
  clientId: string;
  disabled: boolean;
  onCredential: (identityToken: string) => void;
  onError: (message: string) => void;
}

/**
 * Google Identity Services button. The callback receives a Google ID token (JWT), which the server
 * exchanges with POST /auth/providers/google; it never reaches the API from the browser directly.
 */
export function GoogleButton({ clientId, disabled, onCredential, onError }: GoogleButtonProps) {
  const { t, language } = useLanguage();
  const container = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onCredential, onError });
  const [failed, setFailed] = useState(false);
  const [identity, setIdentity] = useState<GoogleIdentity | null>(null);

  useEffect(() => {
    callbacks.current = { onCredential, onError };
  }, [onCredential, onError]);

  useEffect(() => {
    let cancelled = false;
    loadGoogleIdentity()
      .then((google) => {
        const element = container.current;
        if (cancelled || !element) return;
        google.accounts.id.initialize({
          client_id: clientId,
          ux_mode: "popup",
          auto_select: false,
          cancel_on_tap_outside: true,
          use_fedcm_for_button: true,
          callback: (response) => {
            if (response.credential) callbacks.current.onCredential(response.credential);
            else callbacks.current.onError("Google sign-in did not return a credential. Try again.");
          },
        });
        setIdentity(google);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  useEffect(() => {
    const element = container.current;
    if (!element || !identity) return;
    element.replaceChildren();
    identity.accounts.id.renderButton(element, {
      type: "standard",
      theme: "outline",
      size: "large",
      shape: "pill",
      text: "continue_with",
      logo_alignment: "center",
      locale: language,
      width: Math.min(400, Math.max(200, Math.floor(element.clientWidth))),
    });
  }, [identity, language]);

  if (failed) {
    return <p className={styles.instructions}>{t("Google sign-in is unavailable right now. Use your email and password instead.")}</p>;
  }
  return (
    <div className={styles.googleWrap} aria-disabled={disabled || undefined} inert={disabled}>
      <div ref={container} className={styles.googleButton} />
    </div>
  );
}
