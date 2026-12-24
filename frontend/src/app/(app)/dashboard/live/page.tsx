import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { LiveWhiteboard } from "@/components/live-board/live-whiteboard";

export const metadata: Metadata = { title: "Live whiteboard" };

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export default async function LivePage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  return (
    <>
      <h1 className="sr-only">Live whiteboard</h1>
      <LiveWhiteboard />
    </>
  );
}
