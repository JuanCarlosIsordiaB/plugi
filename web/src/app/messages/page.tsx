import { PageTitle } from "@/lib/i18n/LanguageProvider";
import { Inbox } from "@/components/messages/Inbox";
import { MessagesShell } from "@/components/messages/MessagesShell";

export default function Page() {
  return (
    <>
      <PageTitle text="Messages" />
      <MessagesShell>
        <Inbox />
      </MessagesShell>
    </>
  );
}
