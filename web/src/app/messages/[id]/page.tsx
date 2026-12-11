import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { MessagesShell } from "@/components/messages/MessagesShell";
import { ThreadScreen } from "@/components/messages/Thread";

export default function Page() {
  return (
    <>
      <PageTitle text="Conversation" />
      <MessagesShell>
        <ThreadScreen />
      </MessagesShell>
    </>
  );
}
