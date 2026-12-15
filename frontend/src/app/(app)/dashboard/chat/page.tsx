import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { GeneralChat } from "@/components/general-chat";

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export default async function ChatPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  return <GeneralChat key={userId} />;
}
