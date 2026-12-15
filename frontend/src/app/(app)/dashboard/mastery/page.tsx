import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { MasteryMap } from "@/components/mastery-map";
import { loadMasteryNodes } from "@/lib/mastery";
import { loadProjects } from "@/lib/projects";

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export default async function MasteryPage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  const [projects, nodes] = await Promise.all([
    loadProjects().catch(() => []),
    loadMasteryNodes().catch(() => []),
  ]);

  return (
    <section aria-labelledby="mastery-heading" className="mx-auto w-full max-w-4xl">
      <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
        Progress
      </p>
      <h1 id="mastery-heading" className="mt-0.5 text-2xl font-semibold tracking-tight">
        Mastery map
      </h1>
      <p className="mt-0.5 mb-6 text-sm text-muted-foreground">
        Topics you&apos;ve learned and have mastery over, including ones added from Chat.
      </p>
      <MasteryMap projects={projects} nodes={nodes} />
    </section>
  );
}
