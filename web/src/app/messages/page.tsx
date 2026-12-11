import type { Metadata } from "next";
import { Inbox } from "@/components/messages/Inbox";
import { MessagesShell } from "@/components/messages/MessagesShell";

export const metadata: Metadata = { title: "Messages" };

export default function Page() {
  return (
    <MessagesShell>
      <Inbox />
    </MessagesShell>
  );
}
