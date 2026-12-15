"use client";

import { useAuth } from "@clerk/nextjs";
import { BookOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export function logoSrc(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function ProjectLogo({
  projectId,
  title,
  logo,
  className = "size-4",
  draw = false,
}: {
  projectId: string;
  title: string;
  logo?: string | null;
  className?: string;
  draw?: boolean;
}) {
  const { getToken } = useAuth();
  const router = useRouter();
  const [svg, setSvg] = useState(logo ?? null);
  const asked = useRef(false);

  useEffect(() => {
    if (!draw || svg || asked.current) return;
    asked.current = true;
    (async () => {
      const token = await getToken();
      if (!token) return;
      const res = await fetch(`${API_URL}/api/projects/${projectId}/logo`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data: { logo: string } = await res.json();
      setSvg(data.logo);
      router.refresh();
    })().catch(() => {});
  }, [draw, svg, getToken, projectId, router]);

  if (!svg) return <BookOpen className={className} />;
  return (
    <img
      src={logoSrc(svg)}
      alt={`${title} logo`}
      className={`${className} shrink-0 rounded-[3px]`}
    />
  );
}
