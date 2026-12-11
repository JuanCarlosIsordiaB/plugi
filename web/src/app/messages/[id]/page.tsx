import type { Metadata } from "next";
import { MessagesShell } from "@/components/messages/MessagesShell";
import { ThreadScreen } from "@/components/messages/Thread";

export const metadata: Metadata = { title: "Conversation" };

export default function Page() {
  return (
    <MessagesShell>
      <ThreadScreen />
    </MessagesShell>
  );
}
