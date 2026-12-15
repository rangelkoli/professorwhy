import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell";

// ponytail: AppShell reads cookies(), so this segment can't prerender
export const instant = false;

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
