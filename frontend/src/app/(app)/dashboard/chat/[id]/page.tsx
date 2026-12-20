import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";

import { GeneralChat } from "@/components/general-chat";

export const metadata: Metadata = { title: "Chat" };

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export default async function ChatThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  const { id } = await params;
  const chatId = /^[1-9]\d*$/.test(id) ? Number(id) : NaN;
  if (!Number.isSafeInteger(chatId)) notFound();

  return <GeneralChat key={`${userId}-${chatId}`} chatId={chatId} />;
}
