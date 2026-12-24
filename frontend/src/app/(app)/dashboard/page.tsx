import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { Overview } from "@/components/overview";
import { loadProjects } from "@/lib/projects";

export const metadata: Metadata = { title: "Home" };

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export default async function DashboardPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  const projects = await loadProjects().catch(() => []);

  return (
    <div data-dashboard-shell className="flex flex-1 flex-col px-4 sm:px-6">
      <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col py-6 md:py-8">
        <Overview projects={projects} />
      </div>
    </div>
  );
}
