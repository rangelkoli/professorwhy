import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { NewProject } from "@/components/new-project";

export const metadata: Metadata = { title: "New project" };

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export default async function NewProjectPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  return <NewProject />;
}
