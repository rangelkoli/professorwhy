import { auth } from "@clerk/nextjs/server";
import { cache } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export type MasteryNode = {
  id: string;
  title: string;
  summary: string;
  requires: string[];
  kind?: string;
  source_type?: string;
  source_id?: string;
  source_label?: string;
};

export const loadMasteryNodes = cache(async (): Promise<MasteryNode[]> => {
  const { getToken } = await auth();
  const token = await getToken();
  if (!token) return [];

  const res = await fetch(`${API_URL}/api/mastery/nodes`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Could not load mastery nodes (${res.status})`);

  const data: { nodes: MasteryNode[] } = await res.json();
  return data.nodes;
});
