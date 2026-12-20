import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { KnowledgeUniverse } from "@/components/knowledge-universe";
import { loadKnowledgeGraph } from "@/lib/knowledge";

export const metadata: Metadata = { title: "Knowledge" };

// ponytail: auth() needs the request, so this route can't prerender
export const instant = false;

export default async function KnowledgePage() {
  const { userId } = await auth();
  if (!userId) redirect("/sign-in");

  const graph = await loadKnowledgeGraph().catch(() => ({ nodes: [], edges: [] }));

  return (
    <section
      data-project-canvas
      aria-labelledby="knowledge-heading"
      className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-background"
    >
      <KnowledgeUniverse graph={graph} />
    </section>
  );
}
