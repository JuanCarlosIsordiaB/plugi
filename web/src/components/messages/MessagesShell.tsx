import { Suspense, type ReactNode } from "react";
import { AccountGate } from "@/components/account/AccountGate";
import { AppHeader } from "@/components/home/AppHeader";
import { Progress } from "@/components/ui/controls";
import styles from "@/components/community/community.module.css";

/**
 * The Messages overlay from BuscaPilaHome: the floating header stays on top with Messages selected
 * and the inbox or thread fills the screen below it. Messages require an account (AccountAccess).
 */
export function MessagesShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.messagesScreen}>
      <div className={styles.headerHost}>
        <AppHeader active="messages" />
      </div>
      <div className={styles.messagesBody}>
        {/* Dynamic routes read the pathname at request time, so the gate streams in. */}
        <Suspense fallback={<Progress label="Checking your account…" />}>
          <AccountGate>{children}</AccountGate>
        </Suspense>
      </div>
    </div>
  );
}
