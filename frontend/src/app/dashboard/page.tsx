import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { AppShell } from "@/components/app-shell";
import { Chat } from "@/components/chat";

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export default async function DashboardPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  return (
    <AppShell>
      <div className="pb-6">
        <h1 className="text-lg font-semibold">Chat</h1>
        <p className="text-sm text-muted-foreground">
          Your saved conversation with professorwhy.
        </p>
      </div>
      <Chat key={userId} />
    </AppShell>
  );
}
