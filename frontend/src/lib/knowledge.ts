import { auth } from "@clerk/nextjs/server";
import { cache } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type KnowledgeGraphNode = {
  id: string;
  label: string;
  statement: string;
  kind: string;
  source_type: string;
  source_id: string;
  source_label: string;
  group: string;
  href: string | null;
};

export type KnowledgeGraphEdge = {
  from: string;
  to: string;
  relation: string;
};

export type KnowledgeGraph = {
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
};

export const loadKnowledgeGraph = cache(async (): Promise<KnowledgeGraph> => {
  const { getToken } = await auth();
  const token = await getToken();
  if (!token) return { nodes: [], edges: [] };

  const res = await fetch(`${API_URL}/api/knowledge/graph`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Could not load knowledge graph (${res.status})`);

  const data: KnowledgeGraph = await res.json();
  return { nodes: data.nodes ?? [], edges: data.edges ?? [] };
});
