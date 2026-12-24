"use client";

import { useAuth } from "@clerk/nextjs";
import { useCallback, useSyncExternalStore, type ReactNode } from "react";

import { getProjectArt, subscribeProjectArt } from "@/lib/project-illustrations";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const getServerSnapshot = () => null;

export function ProjectIllustration({
  projectId,
  topicId,
  className,
  fallback = null,
  alt,
}: {
  projectId: string | number;
  topicId?: string | null;
  className?: string;
  fallback?: ReactNode;
  alt?: string;
}) {
  const { getToken, isLoaded, isSignedIn, userId, sessionId, orgId } = useAuth();
  const id = String(projectId);
  const key = isLoaded && isSignedIn && userId
    ? JSON.stringify([userId, sessionId, orgId, id])
    : null;

  const subscribe = useCallback((onChange: () => void) => {
    if (key === null) return () => {};
    return subscribeProjectArt(key, async (signal) => {
      const token = await getToken();
      if (!token || signal.aborted) return null;
      const response = await fetch(`${API_URL}/api/projects/${encodeURIComponent(id)}/illustrations`, {
        signal,
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      return response.ok ? response.json() : null;
    }, onChange);
  }, [getToken, id, key]);
  const getSnapshot = useCallback(() => key === null ? null : getProjectArt(key, topicId), [key, topicId]);
  const art = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  if (!art) return fallback;
  return (
    <svg
      className={className}
      viewBox="-160 -160 320 320"
      stroke="currentColor"
      strokeWidth={6}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={alt ? "img" : undefined}
      aria-label={alt || undefined}
      aria-hidden={alt ? undefined : true}
    >
      {art.paths.map(({ d, fill }, index) => <path key={index} d={d} fill={fill} />)}
    </svg>
  );
}
