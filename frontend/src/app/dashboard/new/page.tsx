import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { NewProject } from "@/components/new-project";

// ponytail: auth() and searchParams need the request, so this route can't prerender
export const instant = false;

export default async function NewProjectPage({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string | string[] }>;
}) {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  const { topic } = await searchParams;
  const created = typeof topic === "string" && topic.trim() ? topic.trim() : null;

  return <NewProject key={created ?? ""} created={created} />;
}
