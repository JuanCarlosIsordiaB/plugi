import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { Suspense } from "react";
import { AuthScreen } from "@/components/auth/AuthScreen";

export default function Page() {
  return (
    <>
      <PageTitle text="Sign in" />
      <Suspense>
        <AuthScreen initial="signIn" />
      </Suspense>
    </>
  );
}
