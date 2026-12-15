import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { Chat } from "@/components/chat";

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export default async function DashboardPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
      <div className="pb-6">
        <h1 className="text-lg font-semibold">Chat</h1>
        <p className="text-sm text-muted-foreground">
          Your saved conversation with professorwhy.
        </p>
      </div>
      <Chat key={userId} />
    </div>
  );
}
